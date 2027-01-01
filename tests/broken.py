"""What can happen to a library behind Syntone's back."""

import sqlite3
from contextlib import closing
from pathlib import Path

from syntone.database import UPGRADES


def damage(folder: Path) -> None:
    """Only the first page of the database is left as it was."""
    file = folder / "syntone.db"
    whole = file.read_bytes()
    file.write_bytes(whole[:4096] + b"\xff" * (len(whole) - 4096))


def is_of_a_newer_syntone(folder: Path) -> None:
    with closing(sqlite3.connect(folder / "syntone.db", autocommit=True)) as database:
        database.execute("UPDATE meta SET schema_version = ?", (len(UPGRADES) + 1,))
