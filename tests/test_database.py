"""The library's database is made at the newest version, upgraded in order, or refused untouched."""

import sqlite3
import threading
from contextlib import closing
from pathlib import Path

import pytest

from syntone.database import UPGRADES, DatabaseRefused, NoLibrary, make_database, open_database

SONGS = "CREATE TABLE songs (title TEXT); INSERT INTO songs VALUES ('one');"
STARS = "ALTER TABLE songs ADD COLUMN stars INTEGER; UPDATE songs SET stars = 5;"


@pytest.fixture
def path(tmp_path: Path) -> Path:
    return tmp_path / "syntone.db"


def make(path: Path, *upgrades: str) -> None:
    make_database(path, (*UPGRADES, *upgrades)).close()


def query(path: Path, sql: str) -> list[tuple]:
    with closing(sqlite3.connect(path)) as database:
        return database.execute(sql).fetchall()


def version(path: Path) -> int:
    return query(path, "SELECT schema_version FROM meta")[0][0]


def test_a_new_database_is_at_the_newest_version(path: Path) -> None:
    make(path)

    assert version(path) == len(UPGRADES)


def test_what_is_written_is_on_the_drive_once_it_is_committed(path: Path) -> None:
    """On a Mac SQLite only asks the drive itself to write when it is told so. No test can cut the
    power, and elsewhere this changes nothing."""
    for opened in make_database, open_database:
        with closing(opened(path)) as database:
            assert database.execute("PRAGMA fullfsync").fetchone() == (1,)


def test_opening_makes_no_database(path: Path) -> None:
    with pytest.raises(NoLibrary, match=r"syntone\.db is not there"):
        open_database(path)
    assert list(path.parent.iterdir()) == []

    path.touch()
    with pytest.raises(NoLibrary, match=r"syntone\.db is empty"):
        open_database(path)
    assert path.read_bytes() == b""


@pytest.mark.parametrize("name", ["100% focus? #1", "müsic & more"])
def test_opening_takes_a_folder_of_any_name(tmp_path: Path, name: str) -> None:
    path = tmp_path / name / "syntone.db"
    path.parent.mkdir()
    make(path)

    open_database(path).close()

    assert [entry.name for entry in tmp_path.iterdir()] == [name]
    assert [entry.name for entry in path.parent.iterdir()] == ["syntone.db"]


def test_an_older_database_is_upgraded_in_order_and_keeps_what_it_holds(path: Path) -> None:
    make(path, SONGS)
    make(path, SONGS, STARS, "UPDATE songs SET stars = stars * 2")

    assert query(path, "SELECT title, stars FROM songs") == [("one", 10)]
    assert version(path) == len(UPGRADES) + 3


def test_a_database_at_the_newest_version_is_left_as_it_is(path: Path) -> None:
    make(path, SONGS)
    before = path.read_bytes()
    make(path, SONGS)

    assert path.read_bytes() == before


def test_an_upgrade_that_fails_halfway_changes_nothing(path: Path) -> None:
    make(path, SONGS)
    before = query(path, "SELECT sql FROM sqlite_schema")

    with pytest.raises(sqlite3.OperationalError, match="nowhere"):
        make(path, SONGS, STARS, "DELETE FROM songs; INSERT INTO nowhere VALUES (1);")

    assert query(path, "SELECT * FROM songs") == [("one",)]
    assert query(path, "SELECT sql FROM sqlite_schema") == before
    assert version(path) == len(UPGRADES) + 1


def test_a_first_upgrade_that_failed_can_be_tried_again(path: Path) -> None:
    with pytest.raises(sqlite3.OperationalError):
        make(path, "INSERT INTO nowhere VALUES (1)")
    make(path)

    assert version(path) == len(UPGRADES)


def test_a_new_database_that_another_process_still_writes_to_is_waited_for(path: Path) -> None:
    """As when two start at once: the write-ahead log is not on yet, and the other one writes."""
    make(path)
    query(path, "PRAGMA journal_mode = DELETE")
    other = sqlite3.connect(path, autocommit=True, check_same_thread=False)
    other.execute("BEGIN IMMEDIATE")
    end = threading.Timer(0.3, other.execute, ["COMMIT"])
    end.start()

    make(path)

    end.join()
    other.close()
    assert query(path, "PRAGMA journal_mode") == [("wal",)]


def test_a_newer_database_is_refused_and_left_as_it_is(path: Path) -> None:
    make(path, SONGS)
    before = path.read_bytes()

    with pytest.raises(DatabaseRefused, match=r"syntone\.db .*newer"):
        make(path)

    assert path.read_bytes() == before
    assert list(path.parent.iterdir()) == [path]


@pytest.mark.parametrize(
    "sql",
    [
        "CREATE TABLE recipes (name TEXT)",
        "CREATE TABLE meta (key TEXT, value TEXT)",
        "CREATE TABLE meta (schema_version INTEGER)",
        "CREATE TABLE meta (schema_version); INSERT INTO meta VALUES ('one')",
        "CREATE TABLE meta (schema_version); INSERT INTO meta VALUES (0)",
    ],
)
def test_a_database_of_something_else_is_refused_and_left_as_it_is(path: Path, sql: str) -> None:
    with closing(sqlite3.connect(path)) as database:
        database.executescript(sql)
    before = path.read_bytes()

    with pytest.raises(DatabaseRefused, match=r"syntone\.db is not a Syntone library"):
        make(path)

    assert path.read_bytes() == before


def test_a_file_that_is_no_database_is_refused_and_left_as_it_is(path: Path) -> None:
    path.write_text("a shopping list, long enough to hold a header\n" * 50)
    before = path.read_bytes()

    with pytest.raises(DatabaseRefused, match=r"syntone\.db is not a Syntone library"):
        make(path)

    assert path.read_bytes() == before
