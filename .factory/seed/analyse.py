"""Measure a track and merge the measured fields into its sidecar `<id>.json`.

Measured: duration_s, sample_rate, bpm, first_beat_s, beats_s, lufs — plus bpm_tracked (the beat tracker's raw
tempo, before the octave correction) and beat_fit_ms (RMS distance of the tracked beats from a straight grid; a large
value means the tempo drifts and a constant-rate lock will slip).

The BPM: librosa's tracker, corrected for octave errors against `bpm_asked` when the sidecar has it (a tracker often
hears half or double time); each beat then moved onto its attack at the full sample rate; then a straight line fitted
through the beats — beat i at first_beat + i·60/bpm. The player locks to bpm and first_beat_s alone, and at 16 Hz one
millisecond is 6° of the modulation's phase, hence the care.
"""

import json
import math
from pathlib import Path

import librosa
import numpy as np
import pyloudnorm
import soundfile as sf

ANALYSIS_SR = 22_050
HOP = 128  # ≈ 5.8 ms per onset frame
OCTAVE_TOLERANCE = 0.08  # a candidate within 8 % of the asked BPM wins


def analyse(flac_path: Path) -> dict:
    flac_path = Path(flac_path)
    audio, sr = sf.read(flac_path, always_2d=True, dtype="float32")
    sidecar_path = flac_path.with_suffix(".json")
    meta = json.loads(sidecar_path.read_text()) if sidecar_path.exists() else {"id": flac_path.stem}

    measured = {"duration_s": round(len(audio) / sr, 3), "sample_rate": sr, "lufs": _lufs(audio, sr)}
    measured.update(_beats(audio.mean(axis=1), sr, meta.get("bpm_asked")))

    meta.update(measured)
    sidecar_path.write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
    return meta


def _lufs(audio: np.ndarray, sr: int) -> float | None:
    value = pyloudnorm.Meter(sr).integrated_loudness(audio)
    return round(float(value), 2) if math.isfinite(value) else None  # silence measures -inf


def choose_bpm(tracked: float, asked: float | None) -> float:
    """The tracked tempo, or its half or double when that lands within tolerance of the asked tempo."""
    if not asked:
        return tracked
    best = min((tracked / 2, tracked, tracked * 2), key=lambda c: abs(math.log(c / asked)))
    return best if abs(math.log(best / asked)) < math.log(1 + OCTAVE_TOLERANCE) else tracked


def _beats(mono: np.ndarray, sr: int, asked: float | None) -> dict:
    y = librosa.resample(mono, orig_sr=sr, target_sr=ANALYSIS_SR)
    # A short window keeps the onset peak close to the attack (n_fft 2048 put beats ~17 ms late, 512 ~7 ms).
    onset = librosa.onset.onset_strength(y=y, sr=ANALYSIS_SR, hop_length=HOP, n_fft=512)
    tempo, _ = librosa.beat.beat_track(onset_envelope=onset, sr=ANALYSIS_SR, hop_length=HOP)
    tracked = float(np.atleast_1d(tempo)[0])
    if tracked <= 0:
        return {"bpm": None, "bpm_tracked": None, "first_beat_s": None, "beats_s": [], "beat_fit_ms": None}

    # Track again at the chosen tempo, so the beat list itself is in that tempo: at double time the off-beats are
    # added, at half time the stronger of the two alternating subsets is kept.
    chosen = choose_bpm(tracked, asked)
    _, frames = librosa.beat.beat_track(onset_envelope=onset, sr=ANALYSIS_SR, hop_length=HOP, bpm=chosen)
    times = _refine(onset, frames)
    result = {"bpm": round(chosen, 3), "bpm_tracked": round(tracked, 3),
              "first_beat_s": round(float(times[0]), 4) if len(times) else None,
              "beats_s": [round(float(t), 4) for t in times], "beat_fit_ms": None}
    if len(times) < 4:
        return result

    # The tracker trims weak beats at the start; walk the grid back while each earlier slot still holds an onset.
    period = 60.0 / chosen
    times, sharp = _attacks(mono, sr, _extend_back(onset, times, period))

    # Fit a straight grid: index each beat by the chosen period (skipped beats keep their place), least squares —
    # over the beats with a clear attack when there are enough of them (the tracker's soft beats, such as the
    # off-beats added at double time, sit ~15 ms off), and then put the soft beats on the grid. The index counts gap
    # by gap: from the first beat at once, the tracker's tempo error (~0.2 %) adds up to a whole beat in 5 minutes.
    index = np.concatenate([[0], np.cumsum(np.maximum(1, np.round(np.diff(times) / period)))])
    use = sharp if sharp.sum() >= max(4, 0.25 * len(times)) else np.ones_like(sharp)
    slope, intercept = np.polyfit(index[use], times[use], 1)
    grid = intercept + slope * index
    residual = (times - grid)[use]
    if use is sharp:
        times = np.where(sharp, times, grid)
    result.update({
        "bpm": round(60.0 / slope, 3),
        "first_beat_s": round(float(intercept), 4),
        "beats_s": [round(float(t), 4) for t in times],
        "beat_fit_ms": round(float(np.sqrt(np.mean(residual**2)) * 1000), 2),
    })
    return result


def _attacks(mono: np.ndarray, sr: int, times: np.ndarray, reach_s: float = 0.02, window_s: float = 0.004,
             min_rise: float = 4.0) -> tuple[np.ndarray, np.ndarray]:
    """Move each beat onto its attack, at the full sample rate.

    The onset envelope peaks a few ms after the attack (≈ 7 ms at n_fft 512) — at 16 Hz that is 0.11 of a cycle. Within
    ±20 ms of each beat, the attack is where the energy of the next 4 ms most exceeds that of the previous 4 ms; a beat
    moves only when that energy rises `min_rise` times and by a loud beat's share, so a soft, attack-less beat keeps
    the tracker's time.
    Returns the times and which of them had such an attack.
    """
    w, reach = int(window_s * sr), int(reach_s * sr)
    energy = np.concatenate([[0.0], np.cumsum(mono.astype(np.float64) ** 2)])
    found = np.array(times, dtype=float)
    rises, jumps = np.zeros(len(times)), np.zeros(len(times))
    for i, t in enumerate(times):
        centre = int(round(t * sr))
        n = np.arange(max(w, centre - reach), min(len(mono) - w, centre + reach) + 1)
        if not len(n):
            continue
        after = energy[n + w] - energy[n]
        before = energy[n] - energy[n - w]
        rise = (after + 1e-12) / (before + 1e-12)
        best = int(np.argmax(rise))
        found[i], rises[i], jumps[i] = n[best] / sr, rise[best], after[best] - before[best]
    # An attack also needs a jump comparable to the loud beats' — a sustained pad's own beating can double its
    # energy within 4 ms, but only by a little energy.
    sharp = (rises >= min_rise) & (jumps >= 0.25 * np.percentile(jumps, 90))
    return np.where(sharp, found, times), sharp


def _extend_back(onset: np.ndarray, times: np.ndarray, period: float) -> np.ndarray:
    frame_s = HOP / ANALYSIS_SR
    beat_frames = np.round(times / frame_s).astype(int)
    floor = 0.3 * float(np.median(onset[np.clip(beat_frames, 0, len(onset) - 1)]))
    reach = max(1, int(0.1 * period / frame_s))  # look ±10 % of a beat around the expected slot
    earlier = []
    t = times[0] - period
    while t >= 0:
        centre = int(round(t / frame_s))
        lo, hi = max(1, centre - reach), min(len(onset) - 1, centre + reach + 1)
        if hi <= lo:
            break
        peak = lo + int(np.argmax(onset[lo:hi]))
        if onset[peak] < floor:
            break
        found = float(_refine(onset, np.array([peak]))[0])
        earlier.append(found)
        t = found - period
    return np.concatenate([np.array(earlier[::-1]), times]) if earlier else times


def _refine(onset: np.ndarray, frames: np.ndarray) -> np.ndarray:
    """Beat frames to seconds, each moved to the parabolic peak of the onset envelope around it (sub-frame)."""
    out = []
    for f in frames:
        f = int(f)
        if 0 < f < len(onset) - 1:
            a, b, c = onset[f - 1], onset[f], onset[f + 1]
            denom = a - 2 * b + c
            shift = 0.5 * (a - c) / denom if denom < 0 else 0.0
            out.append(f + float(np.clip(shift, -0.5, 0.5)))
        else:
            out.append(float(f))
    return librosa.frames_to_time(np.array(out), sr=ANALYSIS_SR, hop_length=HOP)
