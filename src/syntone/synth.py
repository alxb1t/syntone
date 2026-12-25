"""Synthesised tracks: no model is needed to have a sound whose beats and loudness are known."""

from collections.abc import Sequence
from pathlib import Path
from typing import BinaryIO

import numpy as np
import pyloudnorm
import soundfile

SAMPLE_RATE = 48_000
KICK = 0.18  # seconds


def synthesise(beats: Sequence[float], length: float, loudness: float) -> np.ndarray:
    """A soft chord that never falls silent, with a kick on every beat, in stereo.

    `beats` and `length` are in seconds, `loudness` in LUFS.
    """
    time = np.arange(round(length * SAMPLE_RATE)) / SAMPLE_RATE
    chord = ((220.0, 0.0), (261.63, 1.1), (329.63, 2.3))  # the frequency and phase of each tone
    sound = sum((np.sin(2 * np.pi * hertz * time + phase) for hertz, phase in chord), 0 * time) / 12

    after = np.arange(round(KICK * SAMPLE_RATE)) / SAMPLE_RATE
    falling = 50 + 90 * np.exp(-after / 0.03)  # its tone, from 140 to 50 Hz
    kick = 0.7 * np.sin(2 * np.pi * np.cumsum(falling) / SAMPLE_RATE) * np.exp(-after / 0.05)
    for beat in beats:
        start = round(beat * SAMPLE_RATE)
        into = sound[start : start + len(kick)]
        into += kick[: len(into)]

    audio = np.stack([sound, 0.98 * sound], axis=1)
    measured = pyloudnorm.Meter(SAMPLE_RATE).integrated_loudness(audio)
    return audio * 10 ** ((loudness - measured) / 20)


def write_flac(to: Path | BinaryIO, audio: np.ndarray) -> None:
    """Write it as the tracks are: 48 kHz, 24 bit."""
    soundfile.write(to, audio, SAMPLE_RATE, subtype="PCM_24", format="FLAC")
