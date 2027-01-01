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
from syntone.server.door import FILE as KEY_FILE
from tracks import LANTERN, MEASURED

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


def said_by(app: App) -> str:
    """What it said at its start. It is over then, so that another one may use the folder."""
    app.process.kill()
    app.process.wait()
    return app.said


# Where a library is made


def test_without_a_setting_it_makes_its_own_folder_once_and_says_where(
    start: Start, tmp_path: Path
) -> None:
    own = tmp_path / "home/Music/syntone"
    settings = {"HOME": str(tmp_path / "home"), "SYNTONE_FOLDER": ""}

    assert f"a new library in the music folder {own}\n" in said_by(start(**settings))
    assert sorted(entry.name for entry in own.iterdir() if "-" not in entry.name) == [
        "library",
        "syntone.db",
    ]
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


def test_practice_says_where_it_makes_its_library(start: Start, folder: Path) -> None:
    own = folder.with_name("music-practice")

    said = start(SYNTONE_PRACTICE="1").said

    assert f"a new library in the music folder {own}\n" in said
    with open_library(own) as library:
        assert library.tracks() == []
    assert list(folder.iterdir()) == []


def test_a_missing_folder_of_audio_is_made_and_that_of_tracks_is_said(
    start: Start, folder: Path
) -> None:
    audio = folder / "library"
    make_library(folder).close()
    audio.rmdir()

    assert str(audio) not in said_by(start())  # nobody misses it
    assert audio.is_dir()

    with open_library(folder) as library:
        library.add(LANTERN, MEASURED)
    audio.rmdir()
    said = said_by(start())
    assert f"{audio} was not there, so the audio of its tracks is missing." in said
    assert "new library" not in said
    assert audio.is_dir()
    assert str(audio) not in start().said


# A library that is there, and cannot be used


def test_a_file_in_the_place_of_the_folder_is_said(start: Start, folder: Path) -> None:
    folder.rmdir()
    folder.touch()

    assert f"The music folder {folder} is a file, and no folder." in refusal(start)


@pytest.mark.parametrize("name", ["library", "syntone.db"])
def test_a_link_to_a_disk_that_is_away_is_said(start: Start, folder: Path, name: str) -> None:
    (folder / name).symlink_to("/no/such/disk/part")

    assert refusal(start) == (
        f"syntone: {folder / name} is a link to /no/such/disk/part, which is not there. "
        "Connect its disk, or put it back."
    )


def test_a_file_in_the_place_of_the_audio_is_said(start: Start, folder: Path) -> None:
    (folder / "library").touch()

    assert f"{folder / 'library'} is a file, and no folder." in refusal(start)


def test_a_full_disk_is_said(start: Start, folder: Path) -> None:
    """SQLite says it, as its file may not grow. Once there is room, the library is made."""
    full = """
from syntone import database
upgrade = database._upgrade
def upgrade_on_a_full_disk(opened, *more):
    opened.execute("PRAGMA max_page_count = 2")
    upgrade(opened, *more)
database._upgrade = upgrade_on_a_full_disk
"""

    assert refusal(start, full) == (
        f"syntone: The disk of the music folder {folder} is full. Make room on it."
    )
    assert "a new library" in start().said


def test_a_damaged_library_is_said(start: Start, folder: Path) -> None:
    """And no key is made for it: that comes once the library is open."""
    make_library(folder).close()
    damage(folder)

    assert f"{folder / 'syntone.db'} is damaged." in refusal(start)
    assert not (folder / KEY_FILE).exists()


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
    file, link = tmp_path / "file", tmp_path / "link"
    file.touch()
    link.symlink_to("/no/such/disk")

    assert f"The music folder {file} is a file, and no folder." in run("sample", str(file))
    assert f"The music folder {link} is not there. Connect its disk" in run("sample", str(link))
