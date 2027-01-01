"""The sample library: the same tracks for the tests in Python and in Swift."""

import sqlite3
import subprocess
import sys
from collections.abc import Iterator
from contextlib import closing
from pathlib import Path

import numpy as np
import pyloudnorm
import pytest
import soundfile

from copies import PROJECT
from syntone.database import make_database
from syntone.library import Library, Track, make_library, open_library


def make_sample(folder: Path) -> subprocess.CompletedProcess[str]:
    command = [sys.executable, "-m", "syntone", "sample", str(folder)]
    return subprocess.run(command, capture_output=True, text=True)


@pytest.fixture(scope="module")
def folder(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """A sample library as the command makes it. Tests read it only."""
    folder = tmp_path_factory.mktemp("sample")
    made = make_sample(folder)
    assert made.returncode == 0, made.stderr
    return folder


@pytest.fixture
def library(folder: Path) -> Iterator[Library]:
    with open_library(folder) as library:
        yield library


def content(database: sqlite3.Connection) -> dict[str, tuple[str, list[tuple]]]:
    """Each table: the SQL that made it, and its rows."""
    tables = database.execute("SELECT name, sql FROM sqlite_schema WHERE type = 'table'").fetchall()
    return {
        name: (sql, database.execute(f"SELECT * FROM {name} ORDER BY 1").fetchall())
        for name, sql in tables
    }


def test_the_sql_in_git_is_the_sample_library(folder: Path) -> None:
    """Red after a change to the tables or to the sample: `make sample` writes the SQL again."""
    with (
        closing(sqlite3.connect(":memory:")) as loaded,
        closing(sqlite3.connect(folder / "syntone.db")) as made,
    ):
        loaded.executescript((PROJECT / "sample/library.sql").read_text())

        assert content(loaded) == content(made)
        assert loaded.execute("PRAGMA foreign_key_check").fetchall() == []


def test_its_tables_are_the_ones_of_a_new_library(folder: Path, tmp_path: Path) -> None:
    with (
        closing(sqlite3.connect(folder / "syntone.db")) as made,
        closing(make_database(tmp_path / "syntone.db")) as new,
    ):
        assert {name: sql for name, (sql, _) in content(made).items()} == {
            name: sql for name, (sql, _) in content(new).items()
        }


def test_each_track_sounds_as_the_database_says(library: Library, folder: Path) -> None:
    tracks = library.tracks()

    assert {library.audio(track.id) for track in tracks} == set((folder / "library").iterdir())
    for track in tracks:
        facts = track.measured
        assert facts, track.id
        audio, rate = soundfile.read(library.audio(track.id))
        assert (rate, len(audio) / rate) == (facts.sample_rate, facts.length), track.id
        loudness = pyloudnorm.Meter(rate).integrated_loudness(audio)
        assert loudness == pytest.approx(facts.loudness, abs=0.01), track.id
        assert np.abs(audio).max() < 1, track.id
        assert kicks(audio[:, 0], rate) == pytest.approx(facts.beats, abs=0.01), track.id


def kicks(audio: np.ndarray, rate: int) -> list[float]:
    """Where the energy jumps, in seconds: the 24 ms after are over three times the 24 before."""
    window = 24  # of 1 ms each: in that time the chord swells and falls once
    step = rate // 1000
    energy = np.square(audio[: len(audio) // step * step]).reshape(-1, step).sum(axis=1)
    sums = np.convolve(energy, np.ones(window), "valid")
    jumps = sums[window:] / sums[:-window]
    high = np.flatnonzero(jumps > 3)
    groups = np.split(high, np.flatnonzero(np.diff(high) > 1) + 1) if len(high) else []
    return [float(group[np.argmax(jumps[group])] + window) / 1000 for group in groups]


def test_it_holds_every_case_that_an_app_has_to_show(library: Library) -> None:
    tracks = library.tracks()
    beats = {track.id: track.measured.beats for track in tracks if track.measured}

    def holds(case) -> list[Track]:
        return [track for track in tracks if case(track)]

    assert holds(lambda track: track.liked and not track.not_for_me_at)
    assert holds(lambda track: track.not_for_me_at)
    assert holds(lambda track: track.own_name)
    assert holds(lambda track: not track.heard)
    assert holds(lambda track: track.heard and not track.liked)
    assert holds(lambda track: beats[track.id] == ())
    assert holds(lambda track: beats[track.id] and beats[track.id][0] > 4)
    assert holds(lambda track: len(set(np.diff(beats[track.id]).round(3))) > 3)
    # Some selections have more than one track to shuffle, and some have none.
    cells = [(track.category, track.mood) for track in tracks if not track.not_for_me_at]
    assert len(set(cells)) < len(cells)
    assert {category for category, _ in cells} == {c.name for c in library.categories()}
    assert len(set(cells)) < len(library.categories()) * len(library.moods())


def test_a_folder_that_has_a_library_is_left_as_it_is(tmp_path: Path) -> None:
    make_library(tmp_path).close()
    before = (tmp_path / "syntone.db").read_bytes()

    refused = make_sample(tmp_path)

    assert refused.returncode != 0
    assert f"{tmp_path} has a library already" in refused.stderr
    assert "Traceback" not in refused.stderr
    assert (tmp_path / "syntone.db").read_bytes() == before
    assert list((tmp_path / "library").iterdir()) == []
