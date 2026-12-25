"""The sample library: a few short, synthesised tracks, one for each case that an app has to show.

`make sample` writes it to `sample/`. Its SQL text is in git, for tests that have no Python.
"""

import sqlite3
from contextlib import closing
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

import numpy as np

from syntone.library import Library, Measurement, NewTrack, Preset, Pulse, Selection, open_library
from syntone.synth import SAMPLE_RATE, synthesise, write_flac

FIRST_MADE = datetime(2026, 3, 1, 9, tzinfo=UTC)
JUDGED = datetime(2026, 3, 2, 12, tzinfo=UTC)
PRESET = Preset(
    "Glass grid", "soft steady kick, warm pads, no vocals", "Electronic", "Steady", 120, 300
)


@dataclass(frozen=True)
class Sample:
    category: str
    mood: str
    tempo: float
    beats: tuple[float, ...]
    length: float  # seconds
    loudness: float
    kept: bool = False
    liked: bool = False
    not_for_me: bool = False
    own_name: str | None = None


def _even(tempo: float, first: float, length: float) -> tuple[float, ...]:
    """A beat at a straight tempo, from `first` to just before the end."""
    return tuple(np.arange(first, length - 0.2, 60 / tempo).round(4).tolist())


def _uneven(tempo: float, first: float, length: float) -> tuple[float, ...]:
    """The same with each beat up to 40 ms early or late, as a tracker hears a real track."""
    beats = np.array(_even(tempo, first, length))
    return tuple((beats + 0.04 * np.sin(2.4 * np.arange(len(beats)))).round(4).tolist())


# The last two are new. Some selections have no track, such as Cinematic and Driving.
SAMPLES = (
    Sample("Electronic", "Steady", 120, _even(120, 0.25, 12), 12, -14.0, kept=True),
    Sample("Electronic", "Steady", 116, _uneven(116, 0.3, 15), 15, -16.5, liked=True),
    Sample(
        "Classical", "Calm", 90, _even(90, 0.52, 14), 14, -20.0,
        kept=True, own_name="Rain on the roof",
    ),
    Sample("Classical", "Calm", 72, _even(72, 0.4, 10), 10, -18.0, not_for_me=True),
    Sample("Electronic", "Driving", 140, _uneven(140, 0.21, 12), 12, -15.0, liked=True),
    Sample("Cinematic", "Calm", 100, _even(100, 5.4, 16), 16, -17.0),
    Sample("Cinematic", "Steady", 80, (), 10, -30.0),
)  # fmt: skip


def make_sample(folder: Path) -> None:
    """Make the sample library in `folder`, and `library.sql` beside it.

    Raises FileExistsError when the folder has a library: that one may be the real one.
    """
    if (folder / "syntone.db").exists():
        raise FileExistsError(f"{folder} has a library already. It was left as it is.")
    with open_library(folder) as library:
        for number, sample in enumerate(SAMPLES):
            _add(library, number, sample)
        library.save_preset(PRESET)
        library.set_selection(Selection(category="Electronic"))
        library.set_pulse(Pulse.HIGH)
    with closing(sqlite3.connect(folder / "syntone.db")) as database:
        text = "\n".join(database.iterdump())
    (folder / "library.sql").write_text(f"{text}\n")


def _add(library: Library, number: int, sample: Sample) -> None:
    made_at = FIRST_MADE + timedelta(minutes=number)
    track = NewTrack(
        id=f"{made_at:%Y%m%d-%H%M%S}-{sample.category.lower()}",
        category=sample.category,
        mood=sample.mood,
        preset=PRESET.name if sample.category == PRESET.category else None,
        prompt=PRESET.prompt,
        seed=1000 + number,
        model="synthesised",
        asked_tempo=sample.tempo,
        asked_length=sample.length,
        made_at=made_at,
    )
    write_flac(library.audio(track.id), synthesise(sample.beats, sample.length, sample.loudness))
    library.add(track, _facts(sample))
    if sample.kept:
        library.set_heard(track.id, True)
    if sample.liked:
        library.set_liked(track.id, True)
    if sample.not_for_me:
        library.set_not_for_me(track.id, JUDGED)
    if sample.own_name:
        library.set_own_name(track.id, sample.own_name)


def _facts(sample: Sample) -> Measurement:
    tempo = first_beat = beat_fit = None
    if sample.beats:
        number = np.arange(len(sample.beats))
        gap, start = np.polyfit(number, sample.beats, 1)
        off = sample.beats - (start + gap * number)
        tempo, first_beat = round(60 / gap, 3), round(start, 4)
        beat_fit = round(1000 * float(np.sqrt(np.mean(off**2))), 2)
    return Measurement(
        length=sample.length,
        sample_rate=SAMPLE_RATE,
        loudness=sample.loudness,
        tempo=tempo,
        first_beat=first_beat,
        beats=sample.beats,
        beat_fit=beat_fit,
    )
