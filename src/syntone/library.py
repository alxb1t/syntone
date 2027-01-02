"""The music folder: the tracks in `library/`, and beside them the database of all that is known.

docs/library.md says what each table and column means, for whoever reads it without this code.
"""

import hashlib
import json
import logging
import sqlite3
from collections.abc import Collection
from dataclasses import asdict, astuple, dataclass, fields
from datetime import UTC, datetime
from enum import StrEnum
from pathlib import Path
from typing import Any, Self

from syntone.database import NoLibrary, make_database, open_database, writing
from syntone.names import name_for

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class Category:
    name: str
    hue: int


@dataclass(frozen=True, kw_only=True)
class NewTrack:
    """What is known of a track once it is made: what was asked for, and by what it was made."""

    id: str
    category: str
    mood: str
    preset: str | None
    prompt: str
    seed: int
    model: str
    asked_tempo: float  # beats a minute
    asked_length: float  # seconds
    made_at: datetime


@dataclass(frozen=True, kw_only=True)
class Measurement:
    """What was measured in the audio. Times are in seconds from its start."""

    length: float
    sample_rate: int
    loudness: float | None  # LUFS; None for silence
    tempo: float | None  # beats a minute; None when no beat was found
    first_beat: float | None  # of the straight grid at `tempo`; it may lie just before the start
    beats: tuple[float, ...]
    beat_fit: float | None  # how far the beats lie from that grid, in milliseconds (RMS)


class NotAudio(Exception):
    """A file that was to be measured is no audio: nothing will ever be measured in it."""


class Verdict(StrEnum):
    """What the audition says of a track. It has one of these at a time."""

    NEW = "new"  # none yet
    LIKED = "liked"
    KEPT = "kept"
    NOT_FOR_ME = "not for me"


@dataclass(frozen=True, kw_only=True)
class Track(NewTrack):
    given_name: str
    own_name: str | None
    liked: bool
    not_for_me_at: datetime | None  # None while the track is in the library
    heard: bool  # judged at least once; until then the track is new
    measured: Measurement | None

    @property
    def name(self) -> str:
        """The name on screen."""
        return self.own_name or self.given_name

    @property
    def verdict(self) -> Verdict:
        """The audition's word for it, also when it was judged elsewhere."""
        if self.not_for_me_at:
            return Verdict.NOT_FOR_ME
        if self.liked:
            return Verdict.LIKED
        return Verdict.KEPT if self.heard else Verdict.NEW

    @property
    def is_new(self) -> bool:
        """Whether it is to be judged in the audition: not while it is measured still."""
        return self.measured is not None and self.verdict == Verdict.NEW


@dataclass(frozen=True)
class Preset:
    name: str
    prompt: str
    category: str
    mood: str
    tempo: float  # beats a minute
    length: float  # seconds


@dataclass(frozen=True)
class Selection:
    """Favourites, or one category or any with one mood or any. An empty one is Everything."""

    favourites: bool = False
    category: str | None = None
    mood: str | None = None


class Pulse(StrEnum):
    OFF = "Off"
    LOW = "Low"
    MEDIUM = "Medium"
    HIGH = "High"


class NoSuchMood(LookupError):
    """The library has no mood of this name."""


class NoSuchTrack(LookupError):
    """The library has no track of this id."""


class StillInLibrary(Exception):
    """The track is not marked as not for me, so it is not deleted."""


class PresetExists(Exception):
    """There is a preset of this name."""


def open_library(folder: Path) -> "Library":
    """The library that is in the music folder. Raises NoLibrary when there is none, or not all of
    it: nothing is made in its place."""
    database = open_database(folder / "syntone.db")
    try:
        find_library(folder)
    except NoLibrary:
        database.close()
        raise
    return Library(folder, database)


def find_library(folder: Path) -> None:
    """Raises NoLibrary when it is not in the music folder, or not all of it. It opens nothing, so
    it waits for no other program."""
    database, audio = folder / "syntone.db", folder / "library"
    if not database.exists():
        raise NoLibrary(f"{database} is not there")
    if not audio.is_dir():
        raise NoLibrary(f"{audio} is not there")


def make_library(folder: Path) -> "Library":
    """The same, but what is not there is made: the folder, `library/` and the database."""
    (folder / "library").mkdir(parents=True, exist_ok=True)
    try:
        return open_library(folder)
    except NoLibrary:
        return Library(folder, make_database(folder / "syntone.db"), is_new=True)


class Library:
    """One connection to the library. Each write is whole and short, and is there once it returns.

    What does not fit the tables, such as an unknown category, raises sqlite3.IntegrityError.

    It may go from one thread to another, but serves one at a time: each request of the server opens
    its own, and closes it. Opening is quick. Two threads that share one would write into each
    other's transactions, and nothing stops them.
    """

    def __init__(self, folder: Path, database: sqlite3.Connection, is_new: bool = False) -> None:
        self.is_new = is_new  # it was made just now
        self._folder = folder
        self._database = database
        self._database.row_factory = sqlite3.Row

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def close(self) -> None:
        self._database.close()

    def categories(self) -> list[Category]:
        rows = self._database.execute("SELECT name, hue FROM categories ORDER BY position")
        return [Category(*row) for row in rows]

    def moods(self) -> list[str]:
        """From calm to driving."""
        return [
            name for (name,) in self._database.execute("SELECT name FROM moods ORDER BY position")
        ]

    def pulses(self) -> dict[str, Pulse]:
        """How strong the tracks of each mood pulse, in either app."""
        rows = self._database.execute("SELECT name, pulse FROM moods ORDER BY position")
        return {name: Pulse(pulse) for name, pulse in rows}

    def set_pulse(self, mood: str, pulse: Pulse) -> None:
        done = self._database.execute("UPDATE moods SET pulse = ? WHERE name = ?", (pulse, mood))
        if not done.rowcount:
            raise NoSuchMood(mood)

    def tracks(self, *, beats: bool = True) -> list[Track]:
        """Every track, also the ones that are not for me; the newest first.

        A track has hundreds of beats, and to read them takes far longer than all the rest. Without
        `beats` each has none.
        """
        rows = self._database.execute(f"{_tracks(beats=beats)} ORDER BY made_at DESC, id DESC")
        return [_track(row, beats=beats) for row in rows]

    def track(self, id: str, *, beats: bool = True) -> Track:
        """Without `beats` it has none, as with `tracks`."""
        row = self._database.execute(f"{_tracks(beats=beats)} WHERE id = ?", (id,)).fetchone()
        if row is None:
            raise NoSuchTrack(id)
        return _track(row, beats=beats)

    def new_tracks(self) -> int:
        """How many tracks are new, by the same rule as `Track.is_new`. It reads no beats."""
        (count,) = self._database.execute(
            f"SELECT count(*) FROM ({_tracks(beats=False)}) WHERE length IS NOT NULL"
            " AND NOT heard AND NOT liked AND not_for_me_at IS NULL"
        ).fetchone()
        return count

    def revision(self) -> str:
        """Another text whenever either app has changed what a page shows of the tracks, or how
        strong they pulse. It reads no beats."""
        rows = self._database.execute(
            "SELECT id, name, own_name, category, mood, tempo, length, loudness, made_at,"
            f" liked, heard, not_for_me_at FROM ({_tracks(beats=False)}) ORDER BY id"
        )
        known = ([tuple(row) for row in rows], self.pulses())
        return hashlib.sha256(repr(known).encode()).hexdigest()

    def changes(self) -> int:
        """Another number than before once another connection has written, whatever that was. It
        costs the same with any number of tracks."""
        (number,) = self._database.execute("PRAGMA data_version").fetchone()
        return number

    def settle(self) -> None:
        """Move what was written last from the write-ahead log into the database itself, as SQLite
        does when the last connection closes. It waits for nobody: what a reader or a writer holds
        up stays in the log, until this is called again.

        With an empty log it does nothing. SQLite would tell every other connection of a change, and
        the Mac app would read the whole library for it.
        """
        (_, _, file) = self._database.execute("PRAGMA database_list").fetchone()
        log = Path(f"{file}-wal")
        if not log.exists() or not log.stat().st_size:
            return
        (patience,) = self._database.execute("PRAGMA busy_timeout").fetchone()
        self._database.execute("PRAGMA busy_timeout = 0")
        try:
            # This one leaves the log empty once all of it is moved, which is how that is known.
            self._database.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()
        finally:
            self._database.execute(f"PRAGMA busy_timeout = {patience}")

    def audio(self, id: str) -> Path:
        """Where the audio of a track is, or has to be put."""
        return self._folder / "library" / f"{id}.flac"

    def add(
        self,
        new: NewTrack,
        measured: Measurement | None = None,
        *,
        heard: bool = False,
        liked: bool = False,
        not_for_me_at: datetime | None = None,
    ) -> Track:
        """Add a track. It gets a two-word name that no other track was given or has as its own.

        A track that was judged before it came here brings its verdicts along.
        """
        row = {field.name: getattr(new, field.name) for field in fields(NewTrack)}
        row |= {"made_at": written(new.made_at)} | _measured_columns(measured)
        with writing(self._database):
            taken = self._database.execute(
                "SELECT name FROM tracks UNION SELECT own_name FROM verdicts"
            )
            row["name"] = name_for(new.seed, [name for (name,) in taken])
            self._database.execute(
                f"INSERT INTO tracks ({', '.join(row)}) VALUES ({', '.join(f':{c}' for c in row)})",
                row,
            )
            if heard:
                self.set_heard(new.id, True)
            if liked:
                self.set_liked(new.id, True)
            if not_for_me_at:
                self.set_not_for_me(new.id, not_for_me_at)
        return self.track(new.id)

    def set_measured(self, id: str, measured: Measurement) -> None:
        self._update(id, _measured_columns(measured))

    def set_category(self, id: str, category: str) -> None:
        self._update(id, {"category": category})

    def set_mood(self, id: str, mood: str) -> None:
        self._update(id, {"mood": mood})

    def _update(self, id: str, facts: dict[str, object]) -> None:
        """Write these columns of the track, and leave the others as they are."""
        done = self._database.execute(
            f"UPDATE tracks SET {', '.join(f'{c} = :{c}' for c in facts)} WHERE id = :id",
            facts | {"id": id},
        )
        if not done.rowcount:
            raise NoSuchTrack(id)

    def set_liked(self, id: str, liked: bool) -> None:
        self._judge(id, {"liked": True, "heard": True} if liked else {"liked": False})

    def set_not_for_me(self, id: str, at: datetime | None) -> None:
        """Mark the track as not for me since `at`, or with None bring it back. No file moves."""
        self._judge(
            id,
            {"not_for_me_at": written(at), "heard": True} if at else {"not_for_me_at": None},
        )

    def set_heard(self, id: str, heard: bool) -> None:
        """Keep a track without a like, or make it new again. A like and a not for me do the first
        by themselves."""
        self._judge(id, {"heard": heard})

    def set_verdict(
        self,
        id: str,
        verdict: Verdict,
        at: datetime,
        in_place_of: Collection[Verdict] | None = None,
    ) -> Verdict:
        """Judge the track as the audition does: this verdict, given `at`, in place of all that was
        said before. With NEW it is as if nothing was. When it is to come only `in_place_of`
        some verdicts, any other that the track has now stays. Gives the one that it has then."""
        with writing(self._database):
            if in_place_of is not None and (stands := self.track(id).verdict) not in in_place_of:
                return stands
            self._judge(
                id,
                {
                    "liked": verdict == Verdict.LIKED,
                    "not_for_me_at": written(at) if verdict == Verdict.NOT_FOR_ME else None,
                    "heard": verdict != Verdict.NEW,
                },
            )
        return verdict

    def set_own_name(self, id: str, name: str | None) -> None:
        """Rename the track, or with None go back to the name it was given."""
        self._judge(id, {"own_name": name})

    def _judge(self, id: str, verdict: dict[str, object]) -> None:
        """Write these columns of the track's verdicts, and leave the others as they are."""
        changes = ", ".join(f"{column} = excluded.{column}" for column in verdict)
        done = self._database.execute(
            f"INSERT INTO verdicts (track, {', '.join(verdict)}) "
            f"SELECT id, {', '.join(f':{c}' for c in verdict)} FROM tracks WHERE id = :track "
            f"ON CONFLICT (track) DO UPDATE SET {changes}",
            verdict | {"track": id},
        )
        if not done.rowcount:
            raise NoSuchTrack(id)

    def delete(self, id: str) -> None:
        """Delete a track for good, with its audio and all that is known of it. Raises
        StillInLibrary when it is not marked as not for me.

        The audio goes once the rest is gone for certain, so that no delete leaves a track without
        its audio. What cannot be removed then is a file that no track names, and the log says so.

        A session keeps what it was asked to make, and that this was made, which it may not have
        been told yet. An id cannot lead out of `library/`: the table lets none in with a dot or a
        slash. Of audio that is a link, only the link goes.
        """
        with writing(self._database):
            if not self.track(id).not_for_me_at:
                raise StillInLibrary(id)
            self._database.execute("DELETE FROM tracks WHERE id = ?", (id,))
            self._database.execute(
                "UPDATE session_tracks SET state = 'made' WHERE track = ?", (id,)
            )
        audio = self.audio(id)
        try:
            audio.unlink(missing_ok=True)
        except OSError as wrong:
            log.warning("a track is deleted, but its audio %s stays: %s", audio, wrong.strerror)

    def presets(self) -> list[Preset]:
        rows = self._database.execute(
            "SELECT name, prompt, category, mood, tempo, length FROM presets ORDER BY rowid"
        )
        return [Preset(*row) for row in rows]

    def save_preset(self, preset: Preset) -> None:
        """Save a new one. Raises PresetExists when another has its name: none is replaced."""
        done = self._database.execute(
            "INSERT INTO presets (name, prompt, category, mood, tempo, length) "
            "VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (name) DO NOTHING",
            astuple(preset),
        )
        if not done.rowcount:
            raise PresetExists(preset.name)

    def remove_preset(self, name: str) -> None:
        """What was made from it stays. One that is not there is removed already."""
        self._database.execute("DELETE FROM presets WHERE name = ?", (name,))

    def selection(self) -> Selection:
        """The last one, of either app."""
        favourites, category, mood = self._database.execute(
            "SELECT favourites, category, mood FROM player"
        ).fetchone()
        return Selection(bool(favourites), category, mood)

    def set_selection(self, selection: Selection) -> None:
        self._database.execute(
            "UPDATE player SET favourites = ?, category = ?, mood = ?", astuple(selection)
        )


def _tracks(*, beats: bool) -> str:
    """The query for the rows that `_track` takes. A track has some KB of beats, far more than of
    all the rest, and SQLite carries them along when they are named."""
    facts = [field.name for field in (*fields(NewTrack), *fields(Measurement))]
    if not beats:
        facts.remove("beats")
    # A track without a row in `verdicts` has had none.
    return f"""
        SELECT name, {", ".join(facts)}, own_name, not_for_me_at,
            coalesce(liked, 0) AS liked, coalesce(heard, 0) AS heard
        FROM tracks LEFT JOIN verdicts ON verdicts.track = tracks.id
    """


def _track(row: sqlite3.Row, *, beats: bool) -> Track:
    asked: dict[str, Any] = {field.name: row[field.name] for field in fields(NewTrack)}
    asked["made_at"] = datetime.fromisoformat(row["made_at"])
    measured = None
    if row["length"] is not None:
        facts: dict[str, Any] = {
            field.name: row[field.name] for field in fields(Measurement) if field.name != "beats"
        }
        measured = Measurement(**facts, beats=tuple(json.loads(row["beats"])) if beats else ())
    return Track(
        **asked,
        given_name=row["name"],
        own_name=row["own_name"],
        liked=bool(row["liked"]),
        not_for_me_at=row["not_for_me_at"] and datetime.fromisoformat(row["not_for_me_at"]),
        heard=bool(row["heard"]),
        measured=measured,
    )


def _measured_columns(measured: Measurement | None) -> dict[str, object]:
    if measured is None:
        return {}
    return asdict(measured) | {"beats": json.dumps(measured.beats)}


def written(time: datetime) -> str:
    """The one form of a time in the database: UTC, to the second."""
    if time.tzinfo is None:
        raise ValueError(f"{time} has no time zone")
    return time.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
