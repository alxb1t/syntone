"""The start opens the library, or makes one where it may. Trouble with it ends the start in one
plain sentence, with the path in it, and nothing is made in place of what is missing."""

import os
import sqlite3
import subprocess
import sys
from collections.abc import Callable, Iterator
from contextlib import closing
from pathlib import Path

import pytest

from broken import damage, is_of_a_newer_syntone
from copies import clean_environment
from servers import App, apps
from syntone.library import make_library, open_library

type Start = Callable[..., App]


@pytest.fixture
def start(tmp_path: Path) -> Iterator[Start]:
    with apps(tmp_path) as start:
        yield start


@pytest.fixture
def folder(tmp_path: Path) -> Path:
    return tmp_path / "music"


def refusal(start: Start, change: str = "", **more: object) -> str:
    """What a start says that ends by itself."""
    with pytest.raises(pytest.fail.Exception) as ended:
        start(change, **more)
    said = str(ended.value)
    assert "Traceback" not in said
    [line] = [line for line in said.splitlines() if line.startswith("syntone: ")]
    return line


# Where a library is made


def test_without_a_setting_it_makes_its_own_folder_once_and_says_where(
    start: Start, tmp_path: Path
) -> None:
    own = tmp_path / "home/Music/syntone"
    settings = {"HOME": str(tmp_path / "home"), "SYNTONE_FOLDER": ""}

    first = start(**settings)

    assert f"a new library in the music folder {own}\n" in first.said
    assert sorted(entry.name for entry in own.iterdir() if "-" not in entry.name) == [
        "library",
        "syntone.db",
    ]
    first.process.kill()
    first.process.wait()
    assert "new library" not in start(**settings).said


def test_in_a_folder_that_is_there_it_makes_one_and_says_where(start: Start, folder: Path) -> None:
    (folder / "syntone.db").touch()  # an empty file is no library

    assert f"a new library in the music folder {folder}\n" in start().said

    with open_library(folder) as library:
        assert library.tracks() == []


@pytest.mark.parametrize("named", ["in the environment", "in .env"])
def test_a_folder_that_is_named_and_missing_is_said_and_not_made(
    start: Start, tmp_path: Path, named: str
) -> None:
    gone = tmp_path / "disk/musik"
    setting = {"SYNTONE_FOLDER": str(gone)}

    said = refusal(start, in_file=setting) if named == "in .env" else refusal(start, **setting)

    assert f"The music folder {gone} is not there." in said
    assert "SYNTONE_FOLDER" in said
    assert not gone.parent.exists()


def test_practice_makes_no_folder_beside_a_place_that_is_not_there(
    start: Start, tmp_path: Path
) -> None:
    gone = tmp_path / "disk/music"

    said = refusal(start, SYNTONE_PRACTICE="1", SYNTONE_FOLDER=str(gone))

    assert f"The music folder {gone}-practice is not there." in said
    assert not gone.parent.exists()


# A library that is there, and cannot be used


def test_a_file_in_the_place_of_the_folder_is_said(start: Start, folder: Path) -> None:
    folder.rmdir()
    folder.touch()

    assert f"The music folder {folder} is a file, and no folder." in refusal(start)


def test_a_damaged_library_is_said(start: Start, folder: Path) -> None:
    make_library(folder).close()
    damage(folder)

    assert f"{folder / 'syntone.db'} is damaged." in refusal(start)


def test_a_library_of_a_newer_syntone_is_said(start: Start, folder: Path) -> None:
    make_library(folder).close()
    is_of_a_newer_syntone(folder)

    assert f"{folder / 'syntone.db'} was made by a newer Syntone" in refusal(start)


def test_a_library_that_is_locked_for_too_long_is_said(start: Start, folder: Path) -> None:
    make_library(folder).close()
    with closing(sqlite3.connect(folder / "syntone.db", autocommit=True)) as other:
        other.execute("PRAGMA journal_mode = DELETE")
        other.execute("BEGIN EXCLUSIVE")

        said = refusal(start, "from syntone import database; database.PATIENCE = 0.1")

    assert f"Another program keeps {folder / 'syntone.db'} locked." in said


def test_a_database_that_cannot_be_opened_is_said(start: Start, folder: Path) -> None:
    (folder / "syntone.db").mkdir()

    assert f"{folder / 'syntone.db'} cannot be opened." in refusal(start)


as_root = pytest.mark.skipif(os.geteuid() == 0, reason="root may read and write everything")


@as_root
@pytest.mark.parametrize(("name", "mode"), [("", 0o000), ("", 0o500), ("syntone.db", 0o000)])
def test_a_library_that_syntone_may_not_use_is_said(
    start: Start, folder: Path, name: str, mode: int
) -> None:
    if name:
        make_library(folder).close()
    (folder / name).chmod(mode)

    said = refusal(start)

    folder.chmod(0o700)
    assert str(folder / name) in said
    assert "Allow Syntone to read and write" in said


@as_root
def test_its_own_folder_that_syntone_may_not_make_is_said(start: Start, tmp_path: Path) -> None:
    home = tmp_path / "home"
    home.mkdir(mode=0o500)

    said = refusal(start, HOME=str(home), SYNTONE_FOLDER="")

    assert "Allow Syntone to read and write" in said
    assert str(home) in said


# The other commands


def run(*command: str, **settings: str) -> str:
    """What a command says that fails."""
    done = subprocess.run(
        [sys.executable, "-m", "syntone", *command],
        env=clean_environment() | settings,
        capture_output=True,
        text=True,
    )
    assert done.returncode != 0
    assert "Traceback" not in done.stderr
    return done.stderr


def test_import_makes_no_library_and_says_what_does(tmp_path: Path) -> None:
    folder, home = tmp_path / "music", tmp_path / "home"
    folder.mkdir()

    said = run("import", str(tmp_path), SYNTONE_FOLDER=str(folder))
    own = run("import", str(tmp_path), SYNTONE_FOLDER="", HOME=str(home))
    gone = run("import", str(tmp_path), SYNTONE_FOLDER=str(tmp_path / "musik"))

    assert f"There is no library in {folder}. `make start` makes it." in said
    assert f"There is no library in {home}/Music/syntone. `make start` makes it." in own
    assert f"The music folder {tmp_path / 'musik'} is not there." in gone
    assert list(folder.iterdir()) == []
    assert not home.exists()
    assert not (tmp_path / "musik").exists()


def test_a_sample_that_cannot_be_made_there_is_said(tmp_path: Path) -> None:
    (tmp_path / "file").touch()

    assert str(tmp_path / "file") in run("sample", str(tmp_path / "file"))
