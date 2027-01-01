"""What is heard in a track: its length, its loudness, its tempo and every beat.

The pulse is locked to the beats, and at 16 cycles a second one millisecond is 6° of a cycle, so a
tracker's own times are not enough. librosa finds the beats; its tempo is held against the one that
was asked for, as a tracker often hears half or twice the tempo; each beat is moved onto its attack
at the full sample rate; and a straight grid is fitted through them all, for the tempo. A beat
without a clear attack follows its neighbours that have one, not the grid: a tempo drifts.
"""

import fcntl
import math
from collections.abc import Generator
from contextlib import contextmanager
from itertools import pairwise
from pathlib import Path
from typing import NamedTuple

import librosa
import numpy as np
import pyloudnorm
import soundfile

from syntone.library import Library, Measurement, NotAudio

ANALYSIS_RATE = 22_050
HOP = 128  # samples from one onset frame to the next, about 5.8 ms
FRAME = HOP / ANALYSIS_RATE  # the same in seconds
OCTAVE_TOLERANCE = 0.08  # half or twice the tempo wins when it is this close to the one asked for

REACH = 0.02  # an attack is looked for this many seconds before and after a beat
WINDOW = 0.004  # and is a jump in energy from one stretch of this many seconds to the next
MIN_RISE = 4.0  # by this factor

# What libsndfile says of a file that is no audio: a format that it does not know, a file that is
# malformed, an encoding that it does not know. Every other code can come from a disk that fails for
# a moment, in whatever read.
NO_AUDIO = (1, 3, 4)

SOFT_ERROR = 0.03  # a beat without an attack is heard up to this many seconds off, as a rule 10 ms


class Beats(NamedTuple):
    tempo: float | None = None
    first_beat: float | None = None
    beats: tuple[float, ...] = ()
    beat_fit: float | None = None


def measure_track(library: Library, id: str) -> None:
    """Measure the audio of a track of the library, and write down what was found."""
    asked = library.track(id).asked_tempo
    library.set_measured(id, measure(library.audio(id), asked))


def measure(path: Path, asked_tempo: float) -> Measurement:
    """Measure one audio file, of a track for which this many beats a minute were asked. Raises
    NotAudio for a file that is none; one that cannot be read now raises something else."""
    try:
        audio, rate = soundfile.read(path, always_2d=True, dtype="float32")
    except soundfile.LibsndfileError as wrong:
        if wrong.code in NO_AUDIO:
            raise NotAudio(str(wrong)) from wrong
        raise
    try:
        loudness = pyloudnorm.Meter(rate).integrated_loudness(audio)
    except ValueError as wrong:  # it is too short for a loudness
        raise NotAudio(f"{path}: {wrong}") from wrong
    with _librosa_alone():
        beats = _beats(audio.mean(axis=1), rate, asked_tempo)
    return Measurement(
        length=round(len(audio) / rate, 3),
        sample_rate=rate,
        loudness=round(float(loudness), 2) if math.isfinite(loudness) else None,
        **beats._asdict(),
    )


@contextmanager
def _librosa_alone() -> Generator[None]:
    """Wait until no other process, nor thread, uses this copy of librosa here.

    numba compiles librosa's functions at their first use, not at the import above, and keeps each
    in two files of a cache that all processes share: the function, and a wrapper that finds it by a
    name with a number counted in the process that compiled it. Filled by two processes at once, the
    two files can be of different ones; then every process that reads them calls address 0 and dies.
    """
    with open(librosa.__file__, "rb") as file:  # closed, also by a crash, it is unlocked
        fcntl.flock(file, fcntl.LOCK_EX)
        yield


def _beats(mono: np.ndarray, rate: int, asked: float) -> Beats:
    sound = librosa.resample(mono, orig_sr=rate, target_sr=ANALYSIS_RATE)
    # A short window keeps the peak of an onset close to its attack: about 7 ms late with n_fft 512,
    # 17 ms with 2048.
    onset = librosa.onset.onset_strength(y=sound, sr=ANALYSIS_RATE, hop_length=HOP, n_fft=512)
    heard, _ = _track(onset)
    if heard <= 0:
        return Beats()

    # Tracked again at the tempo that was chosen, so that the beats are in it: at twice the tempo
    # those between are added, at half of it the stronger of every two is kept.
    tempo = _choose(heard, asked)
    _, frames = _track(onset, tempo)
    if not len(frames):
        return Beats()
    times = _peaks(onset, frames)
    if len(times) < 4:  # too few for a grid
        return Beats(round(tempo, 3), round(float(times[0]), 4), _rounded(times))

    period = 60 / tempo
    times, sharp = _attacks(mono, rate, _extend_back(onset, times, period))

    # Number the beats, so that a skipped one keeps its place. Gap by gap: counted from the first
    # beat at once, the error in the tracker's tempo (about 0.2 %) is a whole beat after 5 minutes.
    number = np.concatenate([[0], np.cumsum(np.maximum(1, np.round(np.diff(times) / period)))])
    # The grid goes through the beats with a clear attack, when there are enough of them.
    enough = sharp.sum() >= max(4, 0.25 * len(times))
    used = sharp if enough else np.ones_like(sharp)
    gap, start = np.polyfit(number[used], times[used], 1)
    off = (times - (start + gap * number))[used]
    return Beats(
        tempo=round(60 / float(gap), 3),
        first_beat=round(float(start), 4),
        beats=_rounded(_even_out(times, sharp, number)),
        beat_fit=round(1000 * float(np.sqrt(np.mean(off**2))), 2),
    )


def _even_out(times: np.ndarray, sharp: np.ndarray, number: np.ndarray) -> np.ndarray:
    """Spread the soft beats between two sharp ones evenly, such as those added between the kicks.

    When that moves one of them further than SOFT_ERROR, they stay where they were heard: the tempo
    bends among them, or they have a sound of their own. All of them or none: so the beats rise.
    """
    spread = times.copy()
    for before, after in pairwise(np.flatnonzero(sharp)):
        between, ends = slice(before + 1, after), [before, after]
        even = np.interp(number[between], number[ends], times[ends])
        if np.all(np.abs(even - times[between]) <= SOFT_ERROR):
            spread[between] = even
    return spread


def _rounded(times: np.ndarray) -> tuple[float, ...]:
    return tuple(round(float(time), 4) for time in times)


def _track(onset: np.ndarray, tempo: float | None = None) -> tuple[float, np.ndarray]:
    """librosa's beat tracker: the tempo it hears, or the given one, and the frames of its beats."""
    heard, frames = librosa.beat.beat_track(
        onset_envelope=onset, sr=ANALYSIS_RATE, hop_length=HOP, bpm=tempo
    )
    return float(np.atleast_1d(heard)[0]), np.asarray(frames)


def _choose(heard: float, asked: float) -> float:
    """The tempo heard, or its half or double when that is close to the one asked for."""

    def off(tempo: float) -> float:
        return abs(math.log(tempo / asked))

    closest = min((heard / 2, heard, heard * 2), key=off)
    return closest if off(closest) < math.log(1 + OCTAVE_TOLERANCE) else heard


def _peaks(onset: np.ndarray, frames: np.ndarray) -> np.ndarray:
    """Frames as seconds, each moved to the top of the parabola through it and its neighbours."""
    exact = []
    for frame in map(int, frames):
        shift = 0.0
        if 0 < frame < len(onset) - 1:
            before, here, after = (float(onset[frame + step]) for step in (-1, 0, 1))
            bend = before - 2 * here + after
            if bend < 0:
                shift = min(0.5, max(-0.5, 0.5 * (before - after) / bend))
        exact.append(frame + shift)
    return np.array(exact) * FRAME


def _extend_back(onset: np.ndarray, times: np.ndarray, period: float) -> np.ndarray:
    """The tracker drops weak beats at the start: go back, beat by beat, while there is an onset."""
    beats = np.clip(np.round(times / FRAME).astype(int), 0, len(onset) - 1)
    floor = 0.3 * float(np.median(onset[beats]))
    reach = max(1, int(0.1 * period / FRAME))  # a tenth of a beat to either side
    earlier: list[float] = []
    expected = float(times[0]) - period
    while expected >= 0:
        centre = round(expected / FRAME)
        low, high = max(1, centre - reach), min(len(onset) - 1, centre + reach + 1)
        if high <= low:
            break
        peak = low + int(np.argmax(onset[low:high]))
        if onset[peak] < floor:
            break
        found = float(_peaks(onset, np.array([peak]))[0])
        earlier.append(found)
        expected = found - period
    return np.concatenate([earlier[::-1], times])


def _attacks(mono: np.ndarray, rate: int, times: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Move each beat onto its attack, and say which have one.

    The attack is where the energy after most exceeds the energy before. A soft beat without one
    is moved by as much as the others as a rule, for all are heard a little late.
    """
    window, reach = int(WINDOW * rate), int(REACH * rate)
    energy = np.concatenate([[0.0], np.cumsum(mono.astype(np.float64) ** 2)])
    found = times.copy()
    rises, jumps = np.zeros(len(times)), np.zeros(len(times))
    for beat, time in enumerate(times):
        centre = round(float(time) * rate)
        first, last = max(window, centre - reach), min(len(mono) - window, centre + reach)
        if last < first:
            continue
        at = np.arange(first, last + 1)
        after = energy[at + window] - energy[at]
        before = energy[at] - energy[at - window]
        rise = (after + 1e-12) / (before + 1e-12)
        best = int(np.argmax(rise))
        found[beat], rises[beat], jumps[beat] = at[best] / rate, rise[best], (after - before)[best]
    # The jump must be a loud beat's, too: a long chord can double its energy within 4 ms by
    # itself, but only by a little.
    sharp = (rises >= MIN_RISE) & (jumps >= 0.25 * np.percentile(jumps, 90))
    late = np.median((times - found)[sharp]) if sharp.any() else 0.0
    return np.where(sharp, found, np.maximum(0, times - late)), sharp
