"""A track's length, loudness, tempo and beats are found in its audio, and only they are written."""

from pathlib import Path

import numpy as np
import pytest

import syntone.measure
from syntone.library import Measurement, open_library
from syntone.measure import measure, measure_track
from syntone.synth import synthesise, write_flac
from tracks import LANTERN

FIRST = 0.37
KICKS = np.arange(FIRST, 29.4, 0.6)  # 100 beats a minute


@pytest.fixture(scope="module")
def kicks(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """Half a minute with a kick on every one of KICKS, at -16 LUFS. Tests read it only."""
    path = tmp_path_factory.mktemp("kicks") / "kicks.flac"
    write_flac(path, synthesise(KICKS.tolist(), 30, -16))
    return path


def near(found: tuple[float, ...] | np.ndarray, times: np.ndarray, within: float) -> bool:
    """Each of `times` has one of `found` close to it."""
    return bool(np.abs(np.subtract.outer(times, np.array(found))).min(axis=1).max() < within)


def test_the_tempo_the_beats_and_the_loudness_are_found(kicks: Path) -> None:
    found = measure(kicks, 100)

    assert (found.length, found.sample_rate) == (30.0, 48_000)
    assert found.loudness == pytest.approx(-16, abs=0.01)
    assert found.tempo == pytest.approx(100, rel=0.001)
    # 5 ms: 0.08 of a cycle of the pulse, at 16.7 a second.
    assert found.first_beat == pytest.approx(FIRST, abs=0.005)
    assert found.beats == pytest.approx(KICKS, abs=0.005)
    assert found.beat_fit is not None and found.beat_fit < 5


def test_when_twice_the_tempo_was_asked_for_the_beats_between_are_added(kicks: Path) -> None:
    found = measure(kicks, 200)

    assert found.tempo == pytest.approx(200, rel=0.01)
    assert found.first_beat == pytest.approx(FIRST, abs=0.005)
    assert np.median(np.diff(found.beats)) == pytest.approx(0.3, abs=0.005)
    assert near(found.beats, KICKS, within=0.005)
    assert near(found.beats, KICKS[:-1] + 0.3, within=0.005)


def test_when_half_the_tempo_was_asked_for_every_second_kick_is_a_beat(kicks: Path) -> None:
    found = measure(kicks, 50)

    assert found.tempo == pytest.approx(50, rel=0.01)
    assert np.median(np.diff(found.beats)) == pytest.approx(1.2, abs=0.01)
    assert near(KICKS, np.array(found.beats), within=0.005)


@pytest.mark.parametrize("asked", [150, 230])
def test_a_tempo_that_does_not_fit_what_was_asked_for_is_measured_as_it_is(
    kicks: Path, asked: float
) -> None:
    assert measure(kicks, asked).tempo == pytest.approx(100, rel=0.001)


@pytest.mark.parametrize(("tempo", "first"), [(120.0, 0.11), (87.0, 0.52), (72.0, 1.3)])
def test_other_tempi(tmp_path: Path, tempo: float, first: float) -> None:
    beats = np.arange(first, 29.8, 60 / tempo).tolist()
    write_flac(tmp_path / "track.flac", synthesise(beats, 30, -16))

    found = measure(tmp_path / "track.flac", tempo)

    assert found.tempo == pytest.approx(tempo, rel=0.01)
    assert found.first_beat == pytest.approx(first, abs=0.005)


def test_the_grid_holds_over_a_whole_track(tmp_path: Path) -> None:
    """The small error in the tracker's tempo must not add up along the 600 beats of 5 minutes."""
    beats = np.arange(0.21, 299.8, 0.5).tolist()
    write_flac(tmp_path / "track.flac", synthesise(beats, 300, -16))

    found = measure(tmp_path / "track.flac", 120)

    assert found.length == 300
    assert found.tempo == pytest.approx(120, rel=1e-4)  # less than 30 ms off at the end
    assert found.first_beat == pytest.approx(0.21, abs=0.005)
    assert found.beat_fit is not None and found.beat_fit < 5


def test_silence_has_no_beat_and_no_loudness(tmp_path: Path) -> None:
    write_flac(tmp_path / "track.flac", np.zeros((10 * 48_000, 2)))

    assert measure(tmp_path / "track.flac", 120) == Measurement(
        length=10.0,
        sample_rate=48_000,
        loudness=None,
        tempo=None,
        first_beat=None,
        beats=(),
        beat_fit=None,
    )


def test_a_like_set_while_a_track_is_measured_is_still_there_afterwards(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    with open_library(tmp_path) as server, open_library(tmp_path) as other_app:
        server.add(LANTERN)
        write_flac(server.audio(LANTERN.id), np.zeros((48_000, 2)))

        def measure_slowly(path: Path, asked_tempo: float) -> Measurement:
            found = measure(path, asked_tempo)
            other_app.set_liked(LANTERN.id, True)
            assert other_app.track(LANTERN.id).measured is None
            return found

        monkeypatch.setattr(syntone.measure, "measure", measure_slowly)
        measure_track(server, LANTERN.id)

        track = server.track(LANTERN.id)
        assert track.liked
        assert track.measured is not None and track.measured.length == 1
