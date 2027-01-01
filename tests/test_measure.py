"""A track's length, loudness, tempo and beats are found in its audio, and only they are written."""

import errno
import os
import subprocess
import sys
import time
from collections.abc import Callable
from pathlib import Path

import numpy as np
import pytest

import syntone.measure
from syntone.library import Measurement, NotAudio, make_library, open_library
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


# A tempo that changes: no straight grid fits these


def bending(periods: np.ndarray) -> np.ndarray:
    """Beats this many seconds apart."""
    return 0.3 + np.concatenate([[0], np.cumsum(periods)])


@pytest.mark.parametrize(("first", "last"), [(0.49, 0.51), (0.54, 0.46)])
def test_a_beat_that_cannot_be_heard_lies_between_its_neighbours_whatever_the_tempo_does(
    tmp_path: Path, first: float, last: float
) -> None:
    beats = bending(np.linspace(first, last, 119))
    kicks = np.delete(beats, np.s_[5::6])
    write_flac(tmp_path / "track.flac", synthesise(kicks.tolist(), 61, -16))

    found = np.array(measure(tmp_path / "track.flac", 120).beats)

    assert len(found) == pytest.approx(len(beats), abs=1)
    assert near(beats, found, within=0.005)
    assert np.diff(found).min() > 0.4


def test_soft_beats_stay_where_they_were_heard_when_the_tempo_bends_among_them(
    tmp_path: Path,
) -> None:
    """Of every 32 beats 16 are soft, and the tempo swings by 3 % up and down meanwhile: a straight
    line from the clear beat before them to the one after lies up to 51 ms off."""
    beats = bending(0.5 * (1 + 0.03 * np.sin(2 * np.pi * np.arange(111) / 60)))
    loud = beats[np.arange(len(beats)) % 32 < 16]
    audio = synthesise(loud.tolist(), 57, -16) + 0.2 * synthesise(beats.tolist(), 57, -16)
    write_flac(tmp_path / "track.flac", audio)

    found = np.array(measure(tmp_path / "track.flac", 120).beats)

    assert len(found) == pytest.approx(len(beats), abs=1)
    assert near(beats, found, within=0.005)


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


def test_a_file_that_is_no_audio_is_told_from_one_that_cannot_be_read_now(tmp_path: Path) -> None:
    """The first never will be measured. The second may be, another time: its disk is away."""
    (tmp_path / "noise.flac").write_text("no audio")
    write_flac(tmp_path / "short.flac", np.zeros((99, 2)))  # 2 ms: too short for a loudness

    with pytest.raises(NotAudio, match="noise.flac"):
        measure(tmp_path / "noise.flac", 120)
    with pytest.raises(NotAudio, match="short.flac"):
        measure(tmp_path / "short.flac", 120)
    with pytest.raises(Exception, match="away.flac") as wrong:
        measure(tmp_path / "away.flac", 120)
    assert not isinstance(wrong.value, NotAudio)


def zeros_within(audio: bytes) -> bytes:
    middle = len(audio) // 2
    return audio[:middle] + bytes(4096) + audio[middle + 4096 :]


def a_bit_changed(audio: bytes) -> bytes:
    middle = len(audio) // 2
    return audio[:middle] + bytes([audio[middle] ^ 1]) + audio[middle + 1 :]


@pytest.mark.parametrize(
    "damaged",
    [
        lambda audio: b"",
        lambda audio: bytes(len(audio)),
        lambda audio: audio[: len(audio) // 2],
        lambda audio: audio[:100] + bytes(len(audio) - 100),
        zeros_within,
        a_bit_changed,
    ],
    ids=["empty", "zeros", "half of it", "zeros after the head", "zeros within", "a bit changed"],
)
def test_a_damaged_file_is_no_audio(
    kicks: Path, tmp_path: Path, damaged: Callable[[bytes], bytes]
) -> None:
    """The disk gives it as it is, so it is never measured, at whatever start."""
    (tmp_path / "track.flac").write_bytes(damaged(kicks.read_bytes()))
    with pytest.raises(NotAudio, match="track.flac"):
        measure(tmp_path / "track.flac", 100)


def test_a_disk_that_fails_while_a_track_is_read_says_nothing_of_the_file(
    kicks: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """It is read once, and whole: nothing else can meet the disk. It is measured another time."""

    def fails(_: Path) -> bytes:
        raise OSError(errno.EIO, "Input/output error")

    with monkeypatch.context() as broken:
        broken.setattr(Path, "read_bytes", fails)
        with pytest.raises(OSError, match="Input/output"):
            measure(kicks, 100)


def test_a_like_set_while_a_track_is_measured_is_still_there_afterwards(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    with make_library(tmp_path) as server, open_library(tmp_path) as other_app:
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


def test_two_processes_that_measure_for_the_first_time_at_once_both_end_well(
    kicks: Path, tmp_path: Path
) -> None:
    """numba compiles librosa's functions at their first use; here into an empty cache."""
    measuring = (
        "import sys, pathlib, syntone.measure as m; m.measure(pathlib.Path(sys.argv[1]), 100)"
    )
    cache = tmp_path / "numba"

    def start() -> subprocess.Popen[bytes]:
        return subprocess.Popen(
            [sys.executable, "-c", measuring, str(kicks)],
            # Not optimised, it compiles in two thirds of the time.
            env=os.environ | {"NUMBA_CACHE_DIR": str(cache), "NUMBA_OPT": "0"},
        )

    with start() as first:
        # The second finds some functions in the cache and not yet the others: without a lock, that
        # ended in a crash every time.
        while first.poll() is None and not list(cache.rglob("*.nbc")):
            time.sleep(0.01)
        assert first.poll() is None, "it ended before it had put anything into the cache"
        with start() as second:
            pass

    assert (first.returncode, second.returncode) == (0, 0)
