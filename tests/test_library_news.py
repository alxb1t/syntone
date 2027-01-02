"""What the news tell of the library. Each open page asks for them every 2 seconds, all day, and
mostly nothing has changed: then they cost the same with any number of tracks, and touch no file."""

import os
import signal
import sqlite3
import subprocess
import sys
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from typing import Any

import httpx2
import pytest
from fastapi.testclient import TestClient

from batches import BATCH
from clocks import JumpingClock
from many_tracks import fill
from servers import apps, browser
from sqlite_asked import Asked
from syntone.gpu.pretend import PretendGpu
from syntone.library import Library, Pulse, make_library, open_library
from syntone.runner import Runner
from syntone.server import create_app
from syntone.session import TrackState, open_sessions
from tracks import MEASURED, another

LOG = ("syntone.db-shm", "syntone.db-wal")


@pytest.fixture
def folder(tmp_path: Path) -> Path:
    folder = tmp_path / "music"
    with make_library(folder) as library:
        for number in range(3):
            library.add(another(number), MEASURED)
    return folder


@pytest.fixture
def client(folder: Path, tmp_path: Path) -> TestClient:
    return server(folder, tmp_path / "dist")


def server(folder: Path, dist: Path) -> TestClient:
    (dist / "assets").mkdir(parents=True, exist_ok=True)
    return browser(create_app(dist, Runner(folder, PretendGpu(), JumpingClock())))


def news(client: TestClient) -> tuple[int, str]:
    """How many tracks are new, and the revision."""
    answer = client.get("/api/session")
    assert answer.status_code == 200, answer.text
    return answer.json()["new_tracks"], answer.json()["revision"]


def known(folder: Path) -> tuple[int, str]:
    """The same, as whoever reads the whole library knows it."""
    with open_library(folder) as library:
        return library.new_tracks(), library.revision()


def elsewhere(program: str, *given: object) -> None:
    """In another process, as the Mac app is one."""
    subprocess.run([sys.executable, "-c", program, *map(str, given)], check=True)


# The statement is the one of docs/library.md.
MAC_LIKES = """
import sqlite3, sys
database = sqlite3.connect(sys.argv[1] + "/syntone.db", autocommit=True)
database.execute("PRAGMA foreign_keys = ON")
database.execute(
    "INSERT INTO verdicts (track, liked, heard) VALUES (?, 1, 1) "
    "ON CONFLICT (track) DO UPDATE SET liked = 1, heard = 1", (sys.argv[2],))
"""


def test_while_nothing_changes_the_news_cost_the_same_with_any_number_of_tracks(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    for count in (5, 500):
        fill(tmp_path / str(count), count)
    steps = []
    asked = Asked(monkeypatch)
    for count in (5, 500):
        client = server(tmp_path / str(count), tmp_path / "dist")
        first = client.get("/api/session").json()

        asked.forget()
        assert client.get("/api/session").json() == first
        steps.append(asked.steps)

        client.put("/api/moods/Calm/pulse", json="Off")
        for _ in range(2):  # the second time the database is opened anew
            client.get("/api/session")
        asked.forget()
        client.get("/api/session")
        steps.append(asked.steps)

    assert len(set(steps)) == 1
    assert steps[0] > 0


def test_a_change_is_in_the_next_news_whoever_made_it(client: TestClient, folder: Path) -> None:
    told = [news(client)]

    def is_told() -> bool:
        told.append(news(client))
        return told[-1] == known(folder) and told[-1] not in told[:-1]

    client.put(f"/api/tracks/{another(0).id}/liked", json=True)
    assert is_told()
    elsewhere(MAC_LIKES, folder, another(1).id)
    assert is_told()
    with open_library(folder) as library:  # as the thread that makes the tracks of a session
        library.add(another(3))
        assert is_told()
        library.set_measured(another(3).id, MEASURED)
        assert is_told()
        library.set_pulse("Calm", Pulse.OFF)
        assert is_told()
    assert [new for new, _ in told] == [3, 2, 1, 1, 2, 2]


def test_the_revision_is_made_once_for_all_who_ask(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Every track goes into it, and each page that reads the library wants it too."""
    made = []
    revision = Library.revision
    monkeypatch.setattr(Library, "revision", lambda library: made.append(1) or revision(library))

    revisions = {client.get("/api/player").json()["revision"] for _ in range(3)}
    revisions.add(news(client)[1])

    assert (len(revisions), len(made)) == (1, 1)


def test_no_beats_are_read_but_to_play_a_track(
    folder: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    with open_library(folder) as library, open_sessions(folder) as sessions:
        session = sessions.begin(BATCH)
        for number in range(3):
            sessions.set_track(session.id, number + 1, TrackState.MADE, another(number).id)
        names = [library.track(another(number).id).name for number in range(3)]
    asked = Asked(monkeypatch)
    client = server(folder, tmp_path / "dist")

    answer = client.get("/api/session").json()
    assert [(track["name"], track["is_new"]) for track in answer["session"]["tracks"]] == [
        (name, True) for name in names
    ]
    assert len(client.get("/api/player").json()["tracks"]) == 3
    assert len(client.get("/api/audition").json()["tracks"]) == 3
    assert {("tracks", "name"), ("tracks", "length")} < asked.read
    assert ("tracks", "beats") not in asked.read

    assert client.get(f"/api/tracks/{another(1).id}/beats").json() == list(MEASURED.beats)
    assert ("tracks", "beats") in asked.read


def test_while_nothing_changes_no_file_comes_or_goes(client: TestClient, folder: Path) -> None:
    """The log of SQLite goes with the last connection, and would come again with the next."""
    news(client)
    os.utime(folder, (0, 0))

    for _ in range(3):
        news(client)

    assert folder.stat().st_mtime == 0  # it is another one once a name in the folder is
    assert {*LOG} < {*os.listdir(folder)}


def test_the_log_of_the_database_is_there_while_the_server_runs_and_gone_after_it(
    tmp_path: Path,
) -> None:
    folder = tmp_path / "music"
    with apps(tmp_path) as start:
        app = start()
        httpx2.get(f"{app.address}/api/session").raise_for_status()
        assert {*LOG} < {*os.listdir(folder)}

        app.signal(signal.SIGINT)
        assert "Traceback" not in app.ended()

    assert not {*LOG} & {*os.listdir(folder)}


def is_another_folder(folder: Path, other: Path) -> None:
    folder.rename(folder.with_name("away"))
    other.rename(folder)


def is_another_file(folder: Path, other: Path) -> None:
    (other / "syntone.db").rename(folder / "syntone.db")


def is_written_over(folder: Path, other: Path) -> None:
    """As `cp` puts a copy back: the file is the same one, with something else in it. In another
    process, for this one would lose its locks of the file with it."""
    subprocess.run(["cp", other / "syntone.db", folder / "syntone.db"], check=True)


@pytest.mark.parametrize("happens", [is_another_folder, is_another_file, is_written_over])
def test_another_library_in_the_place_of_this_one_is_in_the_next_news(
    client: TestClient, folder: Path, tmp_path: Path, happens: Callable[[Path, Path], None]
) -> None:
    other = tmp_path / "other"
    with make_library(other) as library:
        for number in range(3, 9):
            library.add(another(number), MEASURED, liked=number == 3)
    expected = known(other)
    client.put(f"/api/tracks/{another(0).id}/liked", json=True)
    assert news(client) == known(folder)

    happens(folder, other)

    assert news(client) == expected
    assert len(client.get("/api/player").json()["tracks"]) == 6
    client.put(f"/api/tracks/{another(4).id}/liked", json=True)
    assert news(client) == known(folder)
    assert news(client)[0] == 4
    with closing(sqlite3.connect(folder / "syntone.db")) as database:
        assert database.execute("PRAGMA integrity_check").fetchall() == [("ok",)]


def copy_of(folder: Path, place: Path) -> tuple[int, str]:
    """What the news would be of a copy of the database file alone."""
    with make_library(place):
        pass
    subprocess.run(["cp", folder / "syntone.db", place / "syntone.db"], check=True)
    return known(place)


def test_a_copy_of_the_database_alone_has_all_that_was_told(
    client: TestClient, folder: Path, tmp_path: Path
) -> None:
    """Without the log beside it, which is there as long as the server runs."""
    news(client)
    client.put(f"/api/tracks/{another(0).id}/liked", json=True)
    told = news(client)

    assert copy_of(folder, tmp_path / "copy") == told


def test_what_a_reader_has_held_up_is_in_the_file_as_soon_as_it_is_done(
    client: TestClient, folder: Path, tmp_path: Path
) -> None:
    """While somebody reads what was before, SQLite can move nothing that came after that."""
    news(client)
    with closing(sqlite3.connect(folder / "syntone.db", autocommit=True)) as reader:
        reader.execute("BEGIN")
        reader.execute("SELECT count(*) FROM tracks").fetchone()
        client.put(f"/api/tracks/{another(0).id}/liked", json=True)
        told = {news(client) for _ in range(3)}
        assert told == {known(folder)}
        reader.execute("COMMIT")
        assert {news(client)} == told

        assert copy_of(folder, tmp_path / "copy") == known(folder)


def test_the_mac_app_is_told_of_a_change_and_of_the_move_into_the_file_and_then_no_more(
    client: TestClient, folder: Path
) -> None:
    """It reads the whole library each time that it is told."""
    with closing(sqlite3.connect(folder / "syntone.db", autocommit=True)) as mac:

        def told() -> int:
            return mac.execute("PRAGMA data_version").fetchone()[0]

        def after_each_of_the_news() -> list[int]:
            times = []
            for _ in range(4):
                news(client)
                times.append(told() - before)
            return times

        before = told()
        client.put(f"/api/tracks/{another(0).id}/liked", json=True)
        assert told() - before == 1
        assert after_each_of_the_news() == [2, 2, 2, 2]

        before = told()
        mac.execute("UPDATE verdicts SET liked = 0")  # its own, which is no news to it
        assert told() - before == 0
        assert after_each_of_the_news() == [1, 1, 1, 1]


def test_a_database_that_is_a_link_to_another_place_is_whole_by_itself_too(
    client: TestClient, folder: Path, tmp_path: Path
) -> None:
    """SQLite has the log beside the file itself, and not beside the link."""
    elsewhere_it_is = tmp_path / "elsewhere.db"
    (folder / "syntone.db").rename(elsewhere_it_is)
    (folder / "syntone.db").symlink_to(elsewhere_it_is)
    news(client)
    client.put(f"/api/tracks/{another(0).id}/liked", json=True)
    news(client)

    assert copy_of(folder, tmp_path / "copy") == known(folder)


def test_while_another_program_writes_there_are_news_of_what_was_before(
    client: TestClient, folder: Path
) -> None:
    before = news(client)
    with closing(sqlite3.connect(folder / "syntone.db", autocommit=True)) as other:
        other.execute("UPDATE player SET favourites = 1")  # so that the server looks again
        other.execute("BEGIN IMMEDIATE")
        other.execute("UPDATE tracks SET category = 'Classical'")
        assert news(client) == before

        other.execute("COMMIT")
        assert news(client) == known(folder) != before


def test_a_disk_that_takes_no_write_keeps_nobody_from_the_news(
    client: TestClient, folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def fails(_: Library) -> None:
        raise sqlite3.OperationalError("database or disk is full")

    monkeypatch.setattr(Library, "settle", fails)
    with open_library(folder) as library:
        library.set_liked(another(0).id, True)

        assert news(client) == known(folder)


def test_a_connection_that_fails_is_opened_anew_and_nobody_is_told(
    client: TestClient, folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """As when the disk was away for a moment: what was open there stays broken."""
    before = news(client)
    broken: list[Library] = []
    changes = Library.changes

    def fails(library: Library) -> int:
        broken[:] = broken or [library]
        if library is broken[0]:
            raise sqlite3.OperationalError("disk I/O error")
        return changes(library)

    monkeypatch.setattr(Library, "changes", fails)

    assert news(client) == before
    client.put(f"/api/tracks/{another(0).id}/liked", json=True)
    assert news(client) == known(folder)
    with pytest.raises(sqlite3.ProgrammingError, match="closed"):
        broken[0].moods()


def test_when_every_connection_fails_it_is_said_until_one_does_not(
    client: TestClient, folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def fails(_: Library) -> int:
        wrong = sqlite3.OperationalError("disk I/O error")
        wrong.sqlite_errorcode = sqlite3.SQLITE_IOERR
        raise wrong

    with monkeypatch.context() as away:
        away.setattr(Library, "changes", fails)
        assert client.get("/api/session").status_code == 503
        assert client.get("/api/session").status_code == 503

    assert news(client) == known(folder)


def test_many_pages_ask_at_once_while_others_write(client: TestClient, folder: Path) -> None:
    ids = [another(number).id for number in range(3)]

    def likes(number: int) -> None:
        for i in range(20):
            client.put(f"/api/tracks/{ids[number]}/liked", json=i % 2 == 0)

    def asks(_: int) -> None:
        for _ in range(20):
            news(client)

    with ThreadPoolExecutor(8) as threads:
        done: list[Any] = [threads.submit(likes, number) for number in range(3)]
        done += [threads.submit(asks, number) for number in range(5)]
        for one in done:
            one.result()

    assert news(client) == known(folder) == (0, known(folder)[1])
