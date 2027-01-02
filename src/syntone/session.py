"""A session of Make: one batch, one GPU. What is stored of it, step by step.

`Runner` runs one; everybody else reads here how it goes. docs/library.md describes the tables.
"""

import random
import sqlite3
from collections.abc import Iterable
from dataclasses import astuple, dataclass, fields
from datetime import UTC, datetime
from enum import StrEnum
from pathlib import Path
from typing import Any, Self

from syntone.database import open_database, writing, written


@dataclass(frozen=True)
class Asked:
    """A track that is asked for."""

    preset: str | None  # None for a prompt of its own
    prompt: str
    category: str
    mood: str
    tempo: float  # beats a minute
    length: float  # seconds


@dataclass(frozen=True, kw_only=True)
class Batch:
    """What the operator has confirmed."""

    limit: float  # dollars, that the session never passes
    highest_price: float  # dollars an hour
    tracks: tuple[Asked, ...]


class State(StrEnum):
    """What the provider last confirmed about the session's GPU."""

    WAITING = "waiting"  # nothing is rented yet
    RUNNING = "running"
    UNCONFIRMED = "unconfirmed"  # a release was asked for, and may not have happened
    RELEASED = "released"  # nothing is rented any more


class Ending(StrEnum):
    DONE = "done"
    STOPPED = "stopped"
    LIMIT = "limit"
    FAILED = "failed"
    QUIT = "quit"
    GIVEN_UP = "given up"


class StepName(StrEnum):
    WAITING = "waiting"
    STARTING = "starting"
    LOADING = "loading"
    MAKING = "making"
    COPYING = "copying"
    RELEASING = "releasing"


class TrackState(StrEnum):
    QUEUED = "queued"
    MAKING = "making"
    COPYING = "copying"
    MEASURING = "measuring"  # it is copied; the GPU has no more to do with it
    MADE = "made"  # it is in the library
    FAILED = "failed"
    NOT_MADE = "not made"


@dataclass(frozen=True, kw_only=True)
class SessionStep:
    """A stretch of the session, in seconds on its clock. Each track has its own two."""

    name: StepName
    track: int | None  # its number in the batch
    started: float
    ended: float | None


@dataclass(frozen=True, kw_only=True)
class SessionTrack:
    number: int  # its place in the batch, from 1
    asked: Asked
    seed: int
    state: TrackState
    track: str | None  # its id in the library, once it is there; known since its making began


@dataclass(frozen=True, kw_only=True)
class Session:
    id: int
    limit: float
    highest_price: float
    started_at: datetime
    state: State
    tries: int  # in vain: no GPU was free, as a rule
    maybe_rented: bool  # one was asked for, and it was not said that none was rented
    gpu: str | None  # None when none was rented, as the next three
    price: float | None  # dollars an hour
    model: str | None  # what makes the tracks on it
    rented_at: float | None  # since when it costs money, on the session's clock
    ending: Ending | None  # known as soon as nothing more is made
    why: str | None  # what failed, as a sentence
    released_at: datetime | None
    ended_at: datetime | None  # when all that was copied was measured, too
    seen: bool  # its summary was left
    tracks: tuple[SessionTrack, ...]
    steps: tuple[SessionStep, ...]  # the last one is the one it is in, or was in at the end

    def clock(self, now: float | None = None) -> float:
        """The seconds it took until its GPU was released; while it runs, `now` on its clock."""
        last = self.steps[-1]
        if last.ended is not None:
            return last.ended
        return last.started if now is None else max(now, last.started)

    def cost(self, now: float | None = None) -> float:
        """In dollars, so far or in the end: from when the GPU started until it was released."""
        if self.rented_at is None or self.price is None:
            return 0
        return max(0, self.clock(now) - self.rented_at) / 3600 * self.price


class SessionRunning(Exception):
    """There is one that is not over yet."""


class SessionEnding(Exception):
    """It has an ending: it takes no further step."""


class NoSuchSession(LookupError):
    """This database does not have it: another one was put in the place of the one that has."""


def open_sessions(folder: Path) -> "Sessions":
    """The sessions in the database that is in the music folder. Raises NoLibrary when there is
    none."""
    return Sessions(open_database(folder / "syntone.db"))


def mark_deleted(database: sqlite3.Connection, track: str) -> None:
    """The library deletes this track, in a transaction on `database` that this is a part of: so it
    was made. Its session may not have been told that yet, and the runner would measure a file that
    is gone."""
    database.execute(
        "UPDATE session_tracks SET state = ? WHERE track = ?", (TrackState.MADE, track)
    )


class Sessions:
    """One connection to them. As with `Library`, each thread opens its own.

    A time `at` is in seconds on the clock of the session.
    """

    def __init__(self, database: sqlite3.Connection) -> None:
        self._database = database
        self._database.row_factory = sqlite3.Row

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *_: object) -> None:
        self._database.close()

    def newest(self) -> Session | None:
        self._database.execute("BEGIN")  # so that the three tables are read as of one moment
        try:
            return self._newest()
        finally:
            if self._database.in_transaction:  # SQLite ends it by itself on some errors
                self._database.execute("COMMIT")

    def not_measured(self) -> list[tuple[Session, SessionTrack]]:
        """The tracks that are copied and not measured, of the sessions that are over all the same:
        measuring them went wrong in a way that can pass. Each with its session."""
        self._database.execute("BEGIN")
        try:
            rows = self._database.execute(
                "SELECT * FROM sessions WHERE ended_at IS NOT NULL AND id IN "
                "(SELECT session FROM session_tracks WHERE state = 'measuring') ORDER BY id"
            ).fetchall()
            sessions = [self._whole(row) for row in rows]
        finally:
            self._database.execute("COMMIT")
        return [
            (session, track)
            for session in sessions
            for track in session.tracks
            if track.state == TrackState.MEASURING
        ]

    def track_state(self, id: int, number: int) -> TrackState:
        (state,) = self._database.execute(
            "SELECT state FROM session_tracks WHERE session = ? AND number = ?", (id, number)
        ).fetchone()
        return TrackState(state)

    def _newest(self) -> Session | None:
        row = self._database.execute("SELECT * FROM sessions ORDER BY id DESC LIMIT 1").fetchone()
        return None if row is None else self._whole(row)

    def _whole(self, row: sqlite3.Row) -> Session:
        """A session with its tracks and steps."""
        tracks, steps = (
            self._database.execute(
                f"SELECT * FROM {table} WHERE session = ? ORDER BY number", (row["id"],)
            )
            for table in ("session_tracks", "session_steps")
        )
        return _session(row, tracks, steps)

    def begin(self, batch: Batch) -> Session:
        """A new one, in its first step. Raises SessionRunning while another is not over."""
        with writing(self._database):
            if self._database.execute("SELECT 1 FROM sessions WHERE ended_at IS NULL").fetchone():
                raise SessionRunning
            id = self._database.execute(
                "INSERT INTO sessions (spend_limit, highest_price, started_at) VALUES (?, ?, ?)",
                (batch.limit, batch.highest_price, _now()),
            ).lastrowid
            self._database.executemany(
                "INSERT INTO session_tracks (session, number, preset, prompt, category, mood, "
                "tempo, length, seed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                [
                    (id, number, *astuple(asked), random.randrange(2**31))
                    for number, asked in enumerate(batch.tracks, start=1)
                ],
            )
            self._database.execute(
                "INSERT INTO session_steps (session, number, name, started) VALUES (?, 1, ?, 0)",
                (id, StepName.WAITING),
            )
        session = self.newest()
        assert session
        return session

    def making_began(self, id: int, number: int) -> float:
        """When this track of it began to be made."""
        (at,) = self._database.execute(
            "SELECT started FROM session_steps WHERE session = ? AND track = ? AND name = ?",
            (id, number, StepName.MAKING),
        ).fetchone()
        return at

    def next_step(self, id: int, name: StepName, at: float, track: int | None = None) -> None:
        """The step that it was in ends, and this one begins. Raises SessionEnding once the session
        has an ending, so that no step follows the release."""
        with writing(self._database):
            if self._read(id, "ending"):
                raise SessionEnding
            self._next_step(id, name, at, track)

    def set_maybe_rented(self, id: int, maybe: bool) -> None:
        """Whether a GPU may have been rented. To be said before one is asked for, as the process
        may end before there is an answer."""
        self._change(id, maybe_rented=maybe)

    def add_try(self, id: int) -> None:
        """No GPU was free, or it was said in another way that none was rented."""
        self._database.execute(
            "UPDATE sessions SET tries = tries + 1, maybe_rented = 0 WHERE id = ?", (id,)
        )

    def set_rented(self, id: int, gpu: str, price: float, model: str, at: float) -> None:
        """It costs money from now on, whatever else is known of it. Said again, it changes
        nothing."""
        self._database.execute(
            "UPDATE sessions SET gpu = ?, price = ?, model = ?, rented_at = ?, "
            "state = CASE state WHEN 'unconfirmed' THEN state ELSE 'running' END "
            "WHERE id = ? AND gpu IS NULL",
            (gpu, price, model, at, id),
        )

    def set_ending(self, id: int, ending: Ending, why: str | None, at: float) -> None:
        """Nothing more is to be made, and its GPU is to be released. The first ending stays."""
        with writing(self._database):
            if self._read(id, "ending"):
                return
            self._change(id, ending=ending, why=why or self._read(id, "why"))
            if self._read(id, "gpu"):
                self._next_step(id, StepName.RELEASING, at)

    def set_unconfirmed(self, id: int) -> None:
        """A release was asked for, and the provider has not confirmed it. Once it did, that stays:
        the session itself has no GPU any more."""
        self._database.execute(
            "UPDATE sessions SET state = 'unconfirmed' WHERE id = ? AND state <> 'released'", (id,)
        )

    def set_released(self, id: int, at: float, on: datetime) -> None:
        """The provider has confirmed it, `at` this time and `on` this day. The last step ends, and
        with it the clock and the cost."""
        with writing(self._database):
            if self._read(id, "state") != State.RELEASED:
                self._database.execute(
                    "UPDATE session_steps SET ended = :at WHERE session = :id AND "
                    "number = (SELECT max(number) FROM session_steps WHERE session = :id)",
                    {"id": id, "at": at},
                )
                self._change(id, state=State.RELEASED, released_at=written(on))

    def add_failure(self, id: int, why: str) -> None:
        """Something failed that does not end the session. The first one is kept."""
        self._database.execute("UPDATE sessions SET why = coalesce(why, ?) WHERE id = ?", (why, id))

    def take_back(self, id: int, why: str) -> None:
        """This failure is over. When it is the one that is kept, none is any more."""
        self._database.execute("UPDATE sessions SET why = NULL WHERE id = ? AND why = ?", (id, why))

    def set_not_made(self, id: int, number: int) -> None:
        """The session ended before this track was copied. It is what failed when it was being made
        in a session that failed."""
        self._database.execute(
            "UPDATE session_tracks SET state = CASE WHEN state <> 'queued' AND EXISTS "
            "(SELECT 1 FROM sessions WHERE id = session AND ending = 'failed') THEN 'failed' "
            "ELSE 'not made' END WHERE session = ? AND number = ?",
            (id, number),
        )

    def set_over(self, id: int) -> None:
        self._change(id, ended_at=_now())

    def set_seen(self, id: int) -> None:
        self._change(id, seen=True)

    def set_track(self, id: int, number: int, state: TrackState, track: str | None = None) -> None:
        """`track` is its id in the library, for when it is there; None leaves it as it is."""
        self._database.execute(
            "UPDATE session_tracks SET state = ?, track = coalesce(?, track) "
            "WHERE session = ? AND number = ?",
            (state, track, id, number),
        )

    def _next_step(self, id: int, name: StepName, at: float, track: int | None = None) -> None:
        self._database.execute(
            "UPDATE session_steps SET ended = ? WHERE session = ? AND ended IS NULL", (at, id)
        )
        self._database.execute(
            "INSERT INTO session_steps (session, number, name, track, started) "
            "SELECT :id, max(number) + 1, :name, :track, :at FROM session_steps "
            "WHERE session = :id",
            {"id": id, "name": name, "track": track, "at": at},
        )

    def _read(self, id: int, column: str) -> Any:
        row = self._database.execute(
            f"SELECT {column} FROM sessions WHERE id = ?", (id,)
        ).fetchone()
        if row is None:
            raise NoSuchSession(id)
        return row[0]

    def _change(self, id: int, **columns: object) -> None:
        changes = ", ".join(f"{column} = :{column}" for column in columns)
        done = self._database.execute(
            f"UPDATE sessions SET {changes} WHERE id = :id", columns | {"id": id}
        )
        if not done.rowcount:
            raise NoSuchSession(id)


def _session(
    row: sqlite3.Row, tracks: Iterable[sqlite3.Row], steps: Iterable[sqlite3.Row]
) -> Session:
    return Session(
        id=row["id"],
        limit=row["spend_limit"],
        highest_price=row["highest_price"],
        started_at=datetime.fromisoformat(row["started_at"]),
        state=State(row["state"]),
        tries=row["tries"],
        maybe_rented=bool(row["maybe_rented"]),
        gpu=row["gpu"],
        price=row["price"],
        model=row["model"],
        rented_at=row["rented_at"],
        ending=row["ending"] and Ending(row["ending"]),
        why=row["why"],
        released_at=row["released_at"] and datetime.fromisoformat(row["released_at"]),
        ended_at=row["ended_at"] and datetime.fromisoformat(row["ended_at"]),
        seen=bool(row["seen"]),
        tracks=tuple(
            SessionTrack(
                number=track["number"],
                asked=Asked(**{field.name: track[field.name] for field in fields(Asked)}),
                seed=track["seed"],
                state=TrackState(track["state"]),
                track=track["track"],
            )
            for track in tracks
        ),
        steps=tuple(
            SessionStep(
                name=StepName(step["name"]),
                track=step["track"],
                started=step["started"],
                ended=step["ended"],
            )
            for step in steps
        ),
    )


def _now() -> str:
    return written(datetime.now(UTC))
