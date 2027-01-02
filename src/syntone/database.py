"""The library's one SQLite file: made, upgraded in order, or refused and left as it is."""

import sqlite3
import time
from collections.abc import Generator, Sequence
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path

# The schema version is the number of these that ran. A change to the tables is a new entry at the
# end; an entry that is on `main` is never edited.
UPGRADES: tuple[str, ...] = (
    """
    CREATE TABLE meta (schema_version INTEGER NOT NULL) STRICT;
    INSERT INTO meta VALUES (1);
    """,
    # What each table and column means, and who writes it: docs/library.md.
    # The checks guard what both apps write, and an id, which is also the name of a file.
    """
    CREATE TABLE categories (
        name TEXT NOT NULL PRIMARY KEY,
        hue INTEGER NOT NULL,
        position INTEGER NOT NULL UNIQUE
    ) STRICT;
    INSERT INTO categories
        VALUES ('Electronic', 200, 1), ('Classical', 25, 2), ('Cinematic', 285, 3);

    CREATE TABLE moods (
        name TEXT NOT NULL PRIMARY KEY,
        position INTEGER NOT NULL UNIQUE
    ) STRICT;
    INSERT INTO moods VALUES ('Calm', 1), ('Steady', 2), ('Driving', 3);

    CREATE TABLE tracks (
        id TEXT NOT NULL PRIMARY KEY CHECK (
            id GLOB '[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9][0-9][0-9]-?*'
            AND id NOT GLOB '*[^a-z0-9-]*'
        ),
        name TEXT NOT NULL UNIQUE,
        category TEXT NOT NULL REFERENCES categories (name),
        mood TEXT NOT NULL REFERENCES moods (name),
        preset TEXT,
        prompt TEXT NOT NULL,
        seed INTEGER NOT NULL,
        model TEXT NOT NULL,
        asked_tempo REAL NOT NULL,
        asked_length REAL NOT NULL,
        made_at TEXT NOT NULL CHECK (made_at IS strftime('%Y-%m-%dT%H:%M:%SZ', made_at)),
        length REAL,
        sample_rate INTEGER,
        loudness REAL,
        tempo REAL,
        first_beat REAL,
        beats TEXT,
        beat_fit REAL,
        CHECK ((length IS NULL) = (sample_rate IS NULL) AND (length IS NULL) = (beats IS NULL))
    ) STRICT;

    CREATE TABLE verdicts (
        track TEXT NOT NULL PRIMARY KEY REFERENCES tracks (id) ON DELETE CASCADE,
        liked INTEGER NOT NULL DEFAULT 0 CHECK (liked IN (0, 1)),
        not_for_me_at TEXT CHECK (not_for_me_at IS strftime('%Y-%m-%dT%H:%M:%SZ', not_for_me_at)),
        heard INTEGER NOT NULL DEFAULT 0 CHECK (heard IN (0, 1)),
        own_name TEXT CHECK (trim(own_name) <> '')
    ) STRICT;

    CREATE TABLE presets (
        name TEXT NOT NULL PRIMARY KEY,
        prompt TEXT NOT NULL,
        category TEXT NOT NULL REFERENCES categories (name),
        mood TEXT NOT NULL REFERENCES moods (name),
        tempo REAL NOT NULL,
        length REAL NOT NULL
    ) STRICT;

    CREATE TABLE player (
        id INTEGER NOT NULL PRIMARY KEY CHECK (id = 1),
        favourites INTEGER NOT NULL DEFAULT 0 CHECK (favourites IN (0, 1)),
        category TEXT REFERENCES categories (name),
        mood TEXT REFERENCES moods (name),
        pulse TEXT NOT NULL DEFAULT 'Medium' CHECK (pulse IN ('Off', 'Low', 'Medium', 'High')),
        CHECK (NOT favourites OR (category IS NULL AND mood IS NULL))
    ) STRICT;
    INSERT INTO player (id) VALUES (1);
    """,
    # The sessions of Make, and the starter presets: here and only once, so that one that was
    # removed stays away. Their tempos give each beat a whole number of pulses, about 16 a second.
    """
    INSERT OR IGNORE INTO presets (name, category, mood, tempo, length, prompt) VALUES
    ('Low tide', 'Electronic', 'Calm', 80, 300, 'instrumental ambient electronica, slow warm synth pads, a soft round sub bass, a sparse muted pulse, weightless, even dynamics, no vocals, no drops'),
    ('Glass grid', 'Electronic', 'Steady', 120, 300, 'instrumental downtempo electronica, soft steady four-on-the-floor kick, warm analog synth arpeggios, deep pads, minimal, hypnotic, no vocals, no drops'),
    ('Night freight', 'Electronic', 'Driving', 138, 300, 'instrumental minimal techno, dry four-on-the-floor kick, rolling bass line, short muted synth stabs, constant energy, even dynamics, no vocals, no drops'),
    ('Quiet study', 'Classical', 'Calm', 90, 300, 'instrumental modern classical, solo piano with a soft string ensemble, steady flowing arpeggios, minimalist, calm, even dynamics, no vocals'),
    ('Even hands', 'Classical', 'Steady', 96, 300, 'instrumental minimalist classical, two pianos in interlocking repeated patterns, light pizzicato strings, clear and steady, even dynamics, no vocals, no drops'),
    ('Running strings', 'Classical', 'Driving', 120, 300, 'instrumental modern classical, string orchestra in fast repeated notes, a low cello ostinato, piano on every beat, urgent but controlled, even dynamics, no vocals, no drops'),
    ('Lantern hours', 'Cinematic', 'Calm', 100, 300, 'instrumental cinematic ambient score, slow evolving strings and synth pads, a soft pulsing ostinato, spacious, restrained, even dynamics, no vocals, no percussion hits'),
    ('Long road', 'Cinematic', 'Steady', 107, 300, 'instrumental cinematic score, a steady muted string ostinato, soft low drums, warm brass swells held back, patient, even dynamics, no vocals, no drops'),
    ('First light', 'Cinematic', 'Driving', 137, 300, 'instrumental cinematic score, driving staccato strings, deep steady toms, a pulsing synth bass, forward motion from the first bar to the last, even dynamics, no vocals, no drops');

    CREATE TABLE sessions (
        id INTEGER NOT NULL PRIMARY KEY,
        spend_limit REAL NOT NULL CHECK (spend_limit > 0),
        highest_price REAL NOT NULL,
        started_at TEXT NOT NULL CHECK (started_at IS strftime('%Y-%m-%dT%H:%M:%SZ', started_at)),
        state TEXT NOT NULL DEFAULT 'waiting'
            CHECK (state IN ('waiting', 'running', 'unconfirmed', 'released')),
        tries INTEGER NOT NULL DEFAULT 0,
        maybe_rented INTEGER NOT NULL DEFAULT 0 CHECK (maybe_rented IN (0, 1)),
        gpu TEXT,
        price REAL,
        model TEXT,
        rented_at REAL,
        ending TEXT CHECK (ending IN ('done', 'stopped', 'limit', 'failed', 'quit', 'given up')),
        why TEXT,
        released_at TEXT CHECK (released_at IS strftime('%Y-%m-%dT%H:%M:%SZ', released_at)),
        ended_at TEXT CHECK (ended_at IS strftime('%Y-%m-%dT%H:%M:%SZ', ended_at)),
        seen INTEGER NOT NULL DEFAULT 0 CHECK (seen IN (0, 1)),
        CHECK ((gpu IS NULL) = (price IS NULL) AND (gpu IS NULL) = (model IS NULL)
            AND (gpu IS NULL) = (rented_at IS NULL)),
        CHECK (ended_at IS NULL OR (state = 'released' AND ending IS NOT NULL))
    ) STRICT;

    CREATE TABLE session_tracks (
        session INTEGER NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
        number INTEGER NOT NULL CHECK (number > 0),
        preset TEXT,
        prompt TEXT NOT NULL,
        category TEXT NOT NULL REFERENCES categories (name),
        mood TEXT NOT NULL REFERENCES moods (name),
        tempo REAL NOT NULL,
        length REAL NOT NULL,
        seed INTEGER NOT NULL,
        state TEXT NOT NULL DEFAULT 'queued' CHECK (state IN
            ('queued', 'making', 'copying', 'measuring', 'made', 'failed', 'not made')),
        track TEXT UNIQUE,
        PRIMARY KEY (session, number)
    ) STRICT;

    CREATE TABLE session_steps (
        session INTEGER NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
        number INTEGER NOT NULL CHECK (number > 0),
        name TEXT NOT NULL CHECK (name IN
            ('waiting', 'starting', 'loading', 'making', 'copying', 'releasing')),
        track INTEGER,
        started REAL NOT NULL,
        ended REAL,
        PRIMARY KEY (session, number),
        FOREIGN KEY (session, track) REFERENCES session_tracks (session, number),
        CHECK ((track IS NOT NULL) = (name IN ('making', 'copying')))
    ) STRICT;
    """,  # noqa: E501
    # The pulse is as strong as the mood of the track wants it, and no longer the same for all.
    """
    ALTER TABLE moods ADD COLUMN
        pulse TEXT NOT NULL DEFAULT 'Medium' CHECK (pulse IN ('Off', 'Low', 'Medium', 'High'));
    UPDATE moods SET pulse = 'Low' WHERE name = 'Calm';
    UPDATE moods SET pulse = 'High' WHERE name = 'Driving';
    ALTER TABLE player DROP COLUMN pulse;
    """,
)

PATIENCE = 5.0  # seconds that a write waits for the one of the other app


class DatabaseRefused(Exception):
    """The file is not a library this version of Syntone can use. It was not changed."""


class NoLibrary(Exception):
    """There is none to open, or a part of it is missing, as the text says. None was made."""


def open_database(path: Path, upgrades: Sequence[str] = UPGRADES) -> sqlite3.Connection:
    """The database at `path`, at the newest version: upgraded when old.

    The connection may go from one thread to another, but serves one at a time.
    Raises NoLibrary when there is none, which an empty file is too, and DatabaseRefused for a newer
    database, and for a file of something else.
    """
    try:
        return _opened(path, "rw", upgrades)
    except sqlite3.OperationalError:
        try:
            path.stat()  # SQLite does not say why it cannot open a file, but the system does
        except (FileNotFoundError, NotADirectoryError):
            raise NoLibrary(f"{path} is not there") from None
        raise


def make_database(path: Path, upgrades: Sequence[str] = UPGRADES) -> sqlite3.Connection:
    """The same, but made when there is none."""
    return _opened(path, "rwc", upgrades)


def _opened(path: Path, mode: str, upgrades: Sequence[str]) -> sqlite3.Connection:
    """`mode` is SQLite's: only `rwc` makes a database."""
    database = sqlite3.connect(
        f"{path.absolute().as_uri()}?mode={mode}",
        uri=True,
        timeout=PATIENCE,
        autocommit=True,
        check_same_thread=False,
    )
    try:
        # As `files.whole_file`: on macOS a write is on the drive only when that is asked for.
        # Elsewhere it changes nothing. A checkpoint of the write-ahead log goes by it too.
        database.execute("PRAGMA fullfsync = ON")
        version = _version(database, path, len(upgrades))
        if not version and mode == "rw":
            raise NoLibrary(f"{path} is empty")
        if version < len(upgrades):
            _upgrade(database, path, upgrades)
        # Two apps use the file at once: with the write-ahead log, reading and writing never wait
        # for each other. The file keeps this one; foreign keys are a matter of each connection, and
        # come after the upgrades, so that these can rebuild a table that others refer to.
        _use_write_ahead_log(database)
        database.execute("PRAGMA foreign_keys = ON")
    except BaseException:
        database.close()
        raise
    return database


def _use_write_ahead_log(database: sqlite3.Connection) -> None:
    """Switch it on, once no other process writes: SQLite itself gives up at once on this one."""
    give_up = time.monotonic() + PATIENCE
    while True:
        try:
            database.execute("PRAGMA journal_mode = WAL")
            return
        except sqlite3.OperationalError as error:
            if error.sqlite_errorcode != sqlite3.SQLITE_BUSY or time.monotonic() > give_up:
                raise
        time.sleep(0.01)


@contextmanager
def writing(database: sqlite3.Connection) -> Generator[None]:
    """All that is written inside is written, or nothing. No other process writes meanwhile."""
    database.execute("BEGIN IMMEDIATE")
    try:
        yield
        database.execute("COMMIT")
    except BaseException:
        if database.in_transaction:  # SQLite ends it by itself on some errors, like a full disk
            database.execute("ROLLBACK")
        raise


def written(time: datetime) -> str:
    """The one form of a time in the database: UTC, to the second."""
    if time.tzinfo is None:
        raise ValueError(f"{time} has no time zone")
    return time.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _upgrade(database: sqlite3.Connection, path: Path, upgrades: Sequence[str]) -> None:
    """Run the upgrades that are missing, all of them or none."""
    with writing(database):
        # Read again now that no other process can write: one may have upgraded it just before.
        for upgrade in upgrades[_version(database, path, len(upgrades)) :]:
            database.executescript(upgrade)
        database.execute("UPDATE meta SET schema_version = ?", (len(upgrades),))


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
