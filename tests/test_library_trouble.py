"""While the server runs, something happens to the library: each request says what is wrong in one
plain sentence, and makes nothing in place of what is missing."""

import logging
import shutil
import sqlite3
from collections.abc import Callable
from contextlib import closing
from functools import reduce
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from broken import damage, is_of_a_newer_syntone
from clocks import JumpingClock
from servers import HERE, browser
from syntone import database as database_module
from syntone.gpu.pretend import SCENARIOS, PretendGpu
from syntone.library import Library, make_library, open_library
from syntone.runner import Runner
from syntone.server import create_app
from syntone.server import trouble as trouble_module
from syntone.server.door import FILE as KEY_FILE
from syntone.server.guard import NO_KEY
from tracks import LANTERN, MEASURED, NOON

TRACK = f"/api/tracks/{LANTERN.id}"
KIND = {"category": "Electronic", "mood": "Steady", "tempo": 120, "prompt": "soft kick"}
BATCH = {
    "limit": 0.25,
    "highest_price": 0.3,
    "tracks": [KIND | {"preset": None, "length": 10, "count": 1}],
}
# Each request that needs the library, with what it sends.
REQUESTS: dict[tuple[str, str], Any] = {
    ("GET", "/api/player"): None,
    ("PUT", "/api/player/selection"): {"favourites": True},
    ("PUT", "/api/moods/Calm/pulse"): "High",
    ("GET", f"{TRACK}/audio"): None,
    ("GET", f"{TRACK}/beats"): None,
    ("PUT", f"{TRACK}/name"): "Rain",
    ("PUT", f"{TRACK}/category"): "Classical",
    ("PUT", f"{TRACK}/mood"): "Calm",
    ("PUT", f"{TRACK}/liked"): True,
    ("PUT", f"{TRACK}/not-for-me"): None,
    ("DELETE", f"{TRACK}/not-for-me"): None,
    ("DELETE", TRACK): None,
    ("PUT", f"{TRACK}/verdict"): "kept",
    ("GET", "/api/audition"): None,
    ("GET", "/api/presets"): None,
    ("POST", "/api/presets"): KIND | {"name": "Mine", "length": 300},
    ("DELETE", "/api/presets?name=Mine"): None,
    ("GET", "/api/kinds"): None,
    ("GET", "/api/session"): None,
    ("POST", "/api/session"): BATCH,
    ("POST", "/api/session/1/seen"): None,
    ("POST", "/api/release"): None,
}
# The first two do without it. The last needs a session that runs: test_runner_trouble.py has one.
OTHERS = {"/api/offers", "/api/practice", "/api/session/{id}/stop"}


@pytest.fixture
def folder(tmp_path: Path) -> Path:
    folder = tmp_path / "music"
    with make_library(folder) as library:
        library.add(LANTERN, MEASURED)
        library.audio(LANTERN.id).touch()
    return folder


@pytest.fixture
def gpu() -> PretendGpu:
    gpu = PretendGpu(clock=JumpingClock())
    gpu.play(SCENARIOS[0])
    return gpu


@pytest.fixture(params=["at the first question", "later"])
def client(
    tmp_path: Path, folder: Path, gpu: PretendGpu, request: pytest.FixtureRequest
) -> TestClient:
    """From its first question on the server keeps a connection open, of which nobody is to see
    anything when the library goes."""
    (tmp_path / "dist/assets").mkdir(parents=True)
    app = create_app(tmp_path / "dist", Runner(folder, gpu, JumpingClock()), gpu)
    client = browser(app, raise_server_exceptions=False)
    if request.param == "later":
        assert client.get("/api/session").status_code == 200
    return client


def refused(client: TestClient, method: str = "GET", address: str = "/api/session") -> str:
    """The sentence that the answer has. Beside it is only what is known of a GPU."""
    answer = client.request(method, address, json=REQUESTS[method, address])
    assert answer.status_code == 503, answer.text
    assert list(answer.json()) == ["detail", "release"]
    assert not answer.json()["release"]["unconfirmed"]
    return answer.json()["detail"]


def test_every_address_is_among_these_requests(client: TestClient) -> None:
    def route(address: str) -> str:
        names = ((LANTERN.id, "{id}"), ("/1/", "/{id}/"), ("Calm", "{mood}"))
        return reduce(lambda known, name: known.replace(*name), names, address.split("?")[0])

    there_are = {
        (method.upper(), address)
        for address, methods in client.app.openapi()["paths"].items()  # ty: ignore
        for method in methods
        if address.startswith("/api/") and address not in OTHERS
    }
    assert {(method, route(address)) for method, address in REQUESTS} == there_are


@pytest.mark.parametrize(("method", "address"), REQUESTS)
def test_with_the_music_folder_gone_each_request_says_so_and_makes_nothing(
    client: TestClient, folder: Path, method: str, address: str
) -> None:
    folder.rename(folder.with_name("moved"))

    assert refused(client, method, address) == (
        f"The music folder {folder} is not there. Connect its disk, or put the folder back."
    )
    assert not folder.exists()


def test_once_the_folder_is_back_all_is_as_it_was(client: TestClient, folder: Path) -> None:
    moved = folder.with_name("moved")
    before, kept = client.get("/api/player").json(), (folder / KEY_FILE).read_bytes()
    folder.rename(moved)
    refused(client)
    moved.rename(folder)

    assert client.get("/api/player").json() == before
    assert client.put(f"{TRACK}/liked", json=True).status_code == 204
    assert (folder / KEY_FILE).read_bytes() == kept


def test_without_the_key_that_is_said_first_and_a_read_still_says_what_is_wrong(
    client: TestClient, folder: Path
) -> None:
    """Nothing in the library helps who may not write."""
    stranger = TestClient(client.app, base_url=HERE)
    stop = ("POST", "/api/session/1/stop")
    shutil.rmtree(folder)

    for method, address in (*REQUESTS, stop):
        answer = stranger.request(method, address, json=REQUESTS.get((method, address)))
        if method == "GET":
            assert (answer.status_code, str(folder) in answer.json()["detail"]) == (503, True)
        else:
            assert (answer.status_code, answer.json()) == (403, {"detail": NO_KEY})
    assert not folder.exists()


def test_the_link_lets_a_browser_in_also_while_the_folder_is_gone(
    client: TestClient, folder: Path
) -> None:
    """It may be the one that is to release a GPU."""
    folder.rename(folder.with_name("moved"))

    assert browser(client.app).post("/api/release").status_code == 503  # ty: ignore
    assert not folder.exists()


def is_taken_away(folder: Path) -> None:
    for file in folder.glob("syntone.db*"):
        file.unlink()


def is_empty(folder: Path) -> None:
    is_taken_away(folder)
    (folder / "syntone.db").touch()


def loses_its_audio(folder: Path) -> None:
    shutil.rmtree(folder / "library")


def is_a_folder(folder: Path) -> None:
    is_taken_away(folder)
    (folder / "syntone.db").mkdir()


def files(folder: Path) -> dict[str, int]:
    return {str(path.relative_to(folder)): path.stat().st_size for path in folder.rglob("*")}


@pytest.mark.parametrize(
    ("happens", "said"),
    [
        (is_taken_away, "{file} is not there. Put back the one that was there before"),
        (is_empty, "{file} is empty. Put back the one that was there before"),
        (loses_its_audio, "{folder}/library is not there. Put back the one that was there before"),
        (is_a_folder, "{file} cannot be opened. Allow Syntone to read and write"),
        (damage, "{file} is damaged. Put back a copy"),
        (is_of_a_newer_syntone, "{file} was made by a newer Syntone"),
    ],
)
@pytest.mark.parametrize(
    ("method", "address"), [("GET", "/api/session"), ("GET", "/api/player"), ("DELETE", TRACK)]
)
def test_what_is_wrong_with_the_library_is_said_and_nothing_is_changed(
    client: TestClient,
    folder: Path,
    happens: Callable[[Path], None],
    said: str,
    method: str,
    address: str,
) -> None:
    happens(folder)
    before = files(folder)

    assert refused(client, method, address).startswith(
        said.format(folder=folder, file=folder / "syntone.db")
    )
    after = files(folder)
    for log in ("syntone.db-wal", "syntone.db-shm"):  # SQLite may leave its own beside it
        before.pop(log, None)
        after.pop(log, None)
    assert after == before


def test_damage_that_only_a_read_comes_to_is_said(client: TestClient, folder: Path) -> None:
    """The file opens as it should, and one of its tables cannot be read."""
    with closing(sqlite3.connect(folder / "syntone.db", autocommit=True)) as database:
        pages = dict(database.execute("SELECT name, rootpage FROM sqlite_schema"))
        (size,) = database.execute("PRAGMA page_size").fetchone()
    for table, address in (("presets", "/api/presets"), ("sessions", "/api/session")):
        with (folder / "syntone.db").open("r+b") as file:
            file.seek((pages[table] - 1) * size)
            file.write(b"\xff" * size)

        assert f"{folder / 'syntone.db'} is damaged." in refused(client, "GET", address)


def test_a_library_that_another_program_keeps_locked_fails_a_write(
    client: TestClient, folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(database_module, "PATIENCE", 0.1)
    with closing(sqlite3.connect(folder / "syntone.db", autocommit=True)) as other:
        other.execute("BEGIN IMMEDIATE")

        said = refused(client, "PUT", f"{TRACK}/liked")

        assert said.startswith(f"Another program keeps {folder / 'syntone.db'} locked.")
        assert client.get("/api/session").status_code == 200  # nobody waits for it to read


def test_a_full_disk_is_said(
    client: TestClient, folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def write_on_a_full_disk(*_: object) -> None:
        with closing(sqlite3.connect(":memory:")) as full:
            full.execute("PRAGMA max_page_count = 1")
            full.execute("CREATE TABLE one (more)")

    monkeypatch.setattr(Library, "set_selection", write_on_a_full_disk)

    said = refused(client, "PUT", "/api/player/selection")

    assert said == f"The disk of the music folder {folder} is full. Make room on it."


def test_audio_that_cannot_be_removed_does_not_keep_a_track_from_being_deleted(
    client: TestClient, folder: Path
) -> None:
    with open_library(folder) as library:
        library.set_not_for_me(LANTERN.id, NOON)
        audio = library.audio(LANTERN.id)
    audio.unlink()
    audio.mkdir()

    assert client.delete(TRACK).status_code == 204
    assert client.get("/api/player").json()["not_for_me"] == []


@pytest.mark.parametrize(
    "fault",
    [
        sqlite3.IntegrityError("a fault of ours"),
        sqlite3.ProgrammingError("a fault of ours"),
        sqlite3.OperationalError("no such column: a fault of ours"),
        OSError(2, "No such file", "/somewhere/else"),
        OSError("without a file"),
    ],
)
def test_a_fault_of_syntone_is_not_told_as_one_of_the_library(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, fault: Exception
) -> None:
    def breaks(*_: object) -> None:
        raise fault

    monkeypatch.setattr(Library, "set_liked", breaks)

    assert client.put(f"{TRACK}/liked", json=True).status_code == 500
    loud = browser(client.app)  # ty: ignore
    with pytest.raises(type(fault), match="a fault|file"):  # uvicorn prints it with its traceback
        loud.put(f"{TRACK}/liked", json=True)


def test_the_log_has_a_line_for_each_trouble_and_not_for_each_request(
    client: TestClient,
    folder: Path,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    now = 1000.0
    monkeypatch.setattr(trouble_module, "monotonic", lambda: now)
    moved = folder.with_name("moved")
    folder.rename(moved)
    for _ in range(100):  # an open page asks every 2 seconds
        gone = refused(client)
        now += 2
    moved.rename(folder)
    is_empty(folder)
    empty = refused(client)
    shutil.rmtree(folder)
    now += 100
    refused(client)  # it was away for a while, and is back

    lines = [record for record in caplog.records if record.name.startswith("syntone")]
    assert [line.getMessage() for line in lines] == [gone, empty, gone]
    assert all(line.levelno == logging.WARNING and not line.exc_info for line in lines)


def test_practice_and_the_pages_go_on_without_a_library(client: TestClient, folder: Path) -> None:
    shutil.rmtree(folder)

    assert client.get("/api/practice").status_code == 200
    assert client.get("/api/offers").status_code == 200
    assert client.get("/api/nothing").status_code == 404
