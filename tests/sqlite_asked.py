"""What SQLite is asked to do, for tests that hold the server to how much it reads. They count no
time, which another machine would take more of."""

import sqlite3
from typing import Any

import pytest


class Asked:
    """By every connection that is opened from now on, in this process."""

    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.steps = 0  # of SQLite's own machine: some for each row that it goes through
        self.read: set[tuple[str, str]] = set()  # a table, and a column of it
        asked, connect = self, sqlite3.connect

        class Connection(sqlite3.Connection):
            def __init__(self, *what: Any, **how: Any) -> None:
                super().__init__(*what, **how)
                self.set_authorizer(asked._allow)
                self.set_progress_handler(asked._step, 1)

        def opened(*what: Any, **how: Any) -> sqlite3.Connection:
            return connect(*what, **how, factory=Connection)

        monkeypatch.setattr(sqlite3, "connect", opened)

    def forget(self) -> None:
        self.steps = 0
        self.read.clear()

    def _step(self) -> None:
        self.steps += 1

    def _allow(self, action: int, table: str | None, column: str | None, *_: object) -> int:
        if action == sqlite3.SQLITE_READ and table and column:
            self.read.add((table, column))
        return sqlite3.SQLITE_OK
