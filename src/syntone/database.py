"""The library's one SQLite file: made, upgraded in order, or refused and left as it is."""

import sqlite3
from collections.abc import Sequence
from pathlib import Path

# The schema version is the number of these that ran. A change to the tables is a new entry at the
# end; an entry that is on `main` is never edited.
UPGRADES: tuple[str, ...] = (
    """
    CREATE TABLE meta (schema_version INTEGER NOT NULL) STRICT;
    INSERT INTO meta VALUES (1);
    """,
)


class DatabaseRefused(Exception):
    """The file is not a library this version of Syntone can use. It was not changed."""


def open_database(path: Path, upgrades: Sequence[str] = UPGRADES) -> sqlite3.Connection:
    """The database at `path`, at the newest version: made when there is none, upgraded when old.

    Raises DatabaseRefused for a newer database, and for a file of something else.
    """
    database = sqlite3.connect(path, autocommit=True)
    try:
        if _version(database, path, len(upgrades)) < len(upgrades):
            _upgrade(database, path, upgrades)
    except BaseException:
        database.close()
        raise
    return database


def _upgrade(database: sqlite3.Connection, path: Path, upgrades: Sequence[str]) -> None:
    """Run the upgrades that are missing, all of them or none."""
    database.execute("BEGIN IMMEDIATE")
    try:
        # Read again now that no other process can write: one may have upgraded it just before.
        for upgrade in upgrades[_version(database, path, len(upgrades)) :]:
            database.executescript(upgrade)
        database.execute("UPDATE meta SET schema_version = ?", (len(upgrades),))
    except BaseException:
        if database.in_transaction:  # SQLite ends it by itself on some errors, like a full disk
            database.execute("ROLLBACK")
        raise
    database.execute("COMMIT")


def _version(database: sqlite3.Connection, path: Path, newest: int) -> int:
    """The schema version of the file, 0 when it is new and empty."""
    try:
        if not database.execute("SELECT count(*) FROM sqlite_schema").fetchone()[0]:
            return 0
        rows = database.execute("SELECT schema_version FROM meta").fetchall()
    except sqlite3.DatabaseError as error:
        # No such table or column, or no database at all. Anything else, like a lock, is no answer.
        if error.sqlite_errorcode not in (sqlite3.SQLITE_ERROR, sqlite3.SQLITE_NOTADB):
            raise
        rows = []
    match rows:
        case [(int(version),)] if version > newest:
            raise DatabaseRefused(
                f"{path} was made by a newer Syntone: it is at version {version}, and this one "
                f"knows versions up to {newest}. Update Syntone."
            )
        case [(int(version),)] if version > 0:
            return version
    raise DatabaseRefused(f"{path} is not a Syntone library. It was left as it is.")
