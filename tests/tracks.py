"""Tracks for tests: what is known of them, without any audio."""

from dataclasses import replace
from datetime import UTC, datetime

from syntone.library import Measurement, NewTrack

LANTERN = NewTrack(
    id="20260301-090000-electronic",
    category="Electronic",
    mood="Steady",
    preset="Night drive",
    prompt="warm analog synth arpeggios, no vocals",
    seed=7,
    model="a pretend model",
    asked_tempo=120,
    asked_length=300,
    made_at=datetime(2026, 3, 1, 9, tzinfo=UTC),
)
MEASURED = Measurement(
    length=300.0,
    sample_rate=48_000,
    loudness=-14.99,
    tempo=120.779,
    first_beat=-0.0004,
    beats=(0.2064, 0.8785, 1.3782),
    beat_fit=139.91,
)
NOON = datetime(2026, 3, 2, 12, tzinfo=UTC)


def another(number: int, **changes) -> NewTrack:
    """A track like LANTERN, with its own id and seed."""
    return replace(LANTERN, **{"id": f"20260301-0900{number:02}-other", "seed": number} | changes)
