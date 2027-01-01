"""`docs/library.md`, which the Mac app is written from, says what the database is."""

import json
import re
import sqlite3
from collections.abc import Iterator
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path

import pytest

from copies import PROJECT
from syntone.database import UPGRADES, open_database
from syntone.library import Library, Pulse, Selection, open_library
from tracks import LANTERN, MEASURED, NOON, another

PAGE = (PROJECT / "docs/library.md").read_text()

type Tables = dict[str, dict[str, str]]


def described() -> Tables:
    """Each table on the page: its columns, with their types. A `?` says that it can be empty."""
    parts = re.split(r"^### `(\w+)`", PAGE, flags=re.M)[1:]
    return {
        name: dict(re.findall(r"^\| `(\w+)` \| (\w+\??) \|", text, flags=re.M))
        for name, text in zip(parts[::2], parts[1::2], strict=True)
    }


def there_are(database: sqlite3.Connection) -> Tables:
    names = database.execute("SELECT name FROM sqlite_schema WHERE type = 'table'").fetchall()
    return {
        table: {
            column: kind.lower() + ("" if required else "?")
            for _, column, kind, required, *_ in database.execute(f"PRAGMA table_info({table})")
        }
        for (table,) in names
    }


def test_the_page_names_every_table_and_column_there_is_and_no_other(tmp_path: Path) -> None:
    with closing(open_database(tmp_path / "syntone.db")) as database:
        assert described() == there_are(database)


def test_the_page_is_of_the_newest_version() -> None:
    assert re.findall(r"schema version \*\*(\d+)\*\*", PAGE) == [str(len(UPGRADES))]


# The statements that the page gives the Mac app


@pytest.fixture
def library(tmp_path: Path) -> Iterator[Library]:
    with open_library(tmp_path) as library:
        library.add(LANTERN)
        yield library


def run(folder: Path, title: str, **values: object) -> list[tuple]:
    """Run a statement of the page as another app would, with its own connection."""
    found = re.search(rf"^{re.escape(title)}:\n\n```sql\n(.*?)```", PAGE, flags=re.M | re.S)
    assert found, title
    with closing(sqlite3.connect(folder / "syntone.db", autocommit=True)) as other:
        other.execute("PRAGMA foreign_keys = ON")
        return other.execute(found[1], values).fetchall()


def test_its_like_and_unlike_do_what_the_server_does(library: Library, tmp_path: Path) -> None:
    run(tmp_path, "Like", track=LANTERN.id)
    liked = library.track(LANTERN.id)
    run(tmp_path, "Take the like back", track=LANTERN.id)
    taken_back = library.track(LANTERN.id)
    run(tmp_path, "Like", track=LANTERN.id)  # now that the track has a row

    assert (liked.liked, liked.heard) == (True, True)
    assert (taken_back.liked, taken_back.heard) == (False, True)
    assert library.track(LANTERN.id) == liked


def test_its_not_for_me_does_what_the_server_does_and_leaves_a_like(
    library: Library, tmp_path: Path
) -> None:
    library.set_liked(LANTERN.id, True)

    run(tmp_path, "Not for me", track=LANTERN.id)

    track = library.track(LANTERN.id)
    assert track.not_for_me_at
    assert abs((datetime.now(UTC) - track.not_for_me_at).total_seconds()) < 60
    assert (track.liked, track.heard) == (True, True)


def test_a_verdict_on_a_deleted_track_does_what_the_page_says(
    library: Library, tmp_path: Path
) -> None:
    for title in ("Like", "Not for me"):
        with pytest.raises(sqlite3.IntegrityError, match="FOREIGN KEY"):
            run(tmp_path, title, track="20260301-090000-deleted")
    run(tmp_path, "Take the like back", track="20260301-090000-deleted")

    with closing(sqlite3.connect(tmp_path / "syntone.db")) as database:
        assert database.execute("SELECT count(*) FROM verdicts").fetchone() == (0,)


def test_its_selection_and_pulse_are_the_ones_the_server_reads(
    library: Library, tmp_path: Path
) -> None:
    run(tmp_path, "The selection", favourites=0, category="Cinematic", mood=None)
    run(tmp_path, "The pulse of a mood", mood="Calm", pulse="High")

    assert library.selection() == Selection(category="Cinematic")
    assert library.pulses()["Calm"] == Pulse.HIGH
    assert library.pulses()["Steady"] == Pulse.MEDIUM


def test_its_list_of_tracks_leaves_out_what_is_not_for_me_and_not_measured(
    library: Library, tmp_path: Path
) -> None:
    library.add(another(1), MEASURED)
    library.add(another(2), MEASURED)
    library.set_not_for_me(another(2).id, NOON)

    rows = run(tmp_path, "The tracks to play")

    assert [row[0] for row in rows] == [another(1).id]


def test_its_beats_of_one_track_are_those_that_were_measured(
    library: Library, tmp_path: Path
) -> None:
    library.add(another(1), MEASURED)

    rows = run(tmp_path, "The beats of one track", track=another(1).id)

    assert [json.loads(beats) for (beats,) in rows] == [list(MEASURED.beats)]
