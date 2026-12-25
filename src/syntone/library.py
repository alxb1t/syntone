"""The music folder: the tracks in `library/`, and beside them the database of all that is known."""

import sqlite3
from pathlib import Path

from syntone.database import open_database


def open_library(folder: Path) -> sqlite3.Connection:
    """The database of the music folder. The folder, `library/` and the database are made if new."""
    (folder / "library").mkdir(parents=True, exist_ok=True)
    return open_database(folder / "syntone.db")
