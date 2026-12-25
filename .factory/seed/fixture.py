"""A synthetic track at a known tempo, so analysis, the server and the player can be proved without the generator.

A kick on every beat from `first_beat_s`, under a sustained three-note pad that never goes silent — the pad keeps
the signal non-zero everywhere, so the player's gain can be read back sample by sample (output / dry).

Run it as a script to drop a track into a library by hand:  uv run python tests/fixture.py <library-dir>
"""

import json
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

SR = 48_000


def synth(bpm: float = 100.0, first_beat_s: float = 0.37, seconds: float = 30.0, sr: int = SR) -> np.ndarray:
    """Stereo float32 audio, shape (n, 2)."""
    n = int(seconds * sr)
    t = np.arange(n) / sr
    pad = sum(np.sin(2 * np.pi * f * t + p) for f, p in ((220.0, 0.0), (261.63, 1.1), (329.63, 2.3))) / 3
    pad *= 0.25

    kick_len = int(0.18 * sr)
    kt = np.arange(kick_len) / sr
    freq = 50 + 90 * np.exp(-kt / 0.03)  # a pitch drop 140 → 50 Hz
    kick = np.sin(2 * np.pi * np.cumsum(freq) / sr) * np.exp(-kt / 0.05) * 0.7

    y = pad.copy()
    period = 60.0 / bpm
    beat = first_beat_s
    while beat < seconds:
        i = int(round(beat * sr))
        j = min(n, i + kick_len)
        y[i:j] += kick[: j - i]
        beat += period
    return np.stack([y, y * 0.98], axis=1).astype(np.float32)


def make_track(library: Path, track_id: str = "test-100bpm", *, bpm: float = 100.0, first_beat_s: float = 0.37,
               seconds: float = 30.0, sidecar: dict | None = None) -> Path:
    """Write `<id>.flac` and a minimal `<id>.json` into `library`; return the FLAC path."""
    library.mkdir(parents=True, exist_ok=True)
    flac = library / f"{track_id}.flac"
    sf.write(flac, synth(bpm, first_beat_s, seconds), SR, subtype="PCM_24")
    meta = {"id": track_id, "title": f"test {bpm:g} BPM", "tags": ["test"]}
    meta.update(sidecar or {})
    (library / f"{track_id}.json").write_text(json.dumps(meta, indent=2))
    return flac


if __name__ == "__main__":
    print(make_track(Path(sys.argv[1]).expanduser()))
