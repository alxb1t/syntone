"""What the news tell of the library, without reading all of it each time.

Each open page asks every 2 seconds, all day, and mostly nothing has changed.
"""

import sqlite3
from contextlib import suppress
from dataclasses import dataclass
from pathlib import Path
from threading import Lock

from syntone.library import Library, open_library


@dataclass(frozen=True)
class Known:
    new_tracks: int
    revision: str


class LibraryNews:
    """One connection that stays open. SQLite says on it whether any other one has written, in this
    process or in another, and only then the library is read.

    While it is open, the two files of the write-ahead log stay beside the database, and do not come
    and go with each request. It tells nobody that a library is gone or that this Syntone cannot use
    it: each request opens the library for itself, and sees that.
    """

    def __init__(self, folder: Path) -> None:
        self._folder = folder
        self._one_at_a_time = Lock()  # a connection serves one thread, and each page has its own
        self._library: Library | None = None
        self._file: tuple[int, ...] | None = None  # the database that it has open
        self._changes: int | None = None  # of this connection, when `_known` was read
        self._known: Known | None = None

    def read(self) -> Known:
        with self._one_at_a_time:
            # Another library may have come into the place of this one. The connection would go on
            # with the old one, also when that is deleted.
            file = self._file_now()
            if file != self._file:
                self._let_go()
            was_open = self._library is not None
            try:
                return self._read(file)
            except sqlite3.Error:
                self._let_go()
                if not was_open:
                    raise
            # What is broken on a connection, as by a disk that was away, can stay so on it alone.
            return self._read(file)

    def close(self) -> None:
        """At the end of the server. When it is the last connection, SQLite puts all into the
        database and removes the log."""
        if self._one_at_a_time.acquire(timeout=1):  # the end waits for no disk that hangs
            self._let_go()
            self._one_at_a_time.release()

    def _read(self, file: tuple[int, ...] | None) -> Known:
        if not self._library:
            self._library, self._file = open_library(self._folder), file
        library = self._library
        # So that the file alone is the whole library, as it is without the log: for whoever copies
        # it, and when a copy is written over it, which would be mixed with a log of the old one.
        # Each time, as somebody who reads may hold it up; mostly the log is empty. A full disk,
        # say, keeps nobody from reading.
        with suppress(sqlite3.Error, OSError):
            library.settle()
        if self._known is None or library.changes() != self._changes:
            # Before the rest: what is written meanwhile is read once too often, and not missed.
            self._changes = library.changes()
            self._known = Known(library.new_tracks(), library.revision())
        return self._known

    def _let_go(self) -> None:
        if self._library:
            with suppress(sqlite3.Error):
                self._library.close()
        self._library = self._file = self._changes = self._known = None

    def _file_now(self) -> tuple[int, ...] | None:
        """Another one once the database is another file, or was written over. SQLite writes into it
        too, and then it is opened once more than needed."""
        try:
            file = (self._folder / "syntone.db").stat()
        except OSError:
            return None  # whoever opens it says what is wrong
        return file.st_dev, file.st_ino, file.st_size, file.st_mtime_ns
