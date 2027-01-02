"""`make start` is the one command that starts the app. It is run on a copy of the project."""

import os
import pty
import re
import signal
import socket
import sqlite3
import subprocess
import sys
from collections.abc import Callable, Iterator
from contextlib import closing
from pathlib import Path

import httpx2
import pytest

from copies import clean_environment
from servers import address_in, come_by, until_it_serves
from session_scenarios import until
from syntone.database import UPGRADES
from syntone.library import open_library
from syntone.session import open_sessions

type Start = Callable[..., subprocess.Popen[str]]

NOT_RENTED = {"unconfirmed": False, "asking": False, "why": None, "should_have_stopped": False}
# What rents, and what keeps a test that is wrong from getting to RunPod with it.
RENTING = {"SYNTONE_RENT": "1", "RUNPOD_API_KEY": "a-key"}
NO_RUNPOD = {name: "http://127.0.0.1:9" for name in ("HTTPS_PROXY", "https_proxy")}


@pytest.fixture
def start(copy: Path) -> Iterator[Start]:
    """Runs `make start`, or another command, with a music folder, a port and other settings, and
    stops it after the test. With `in_file` those are in `.env`, and not in the environment."""
    started: list[subprocess.Popen[str]] = []
    # Without a terminal, uv passes Ctrl-C on to an app that has it already, as if pressed twice.
    keyboard, terminal = pty.openpty()

    def start(
        folder: Path,
        port: str = "0",
        command: str = "start",
        in_file: dict[str, str] | None = None,
        **settings: str,
    ) -> subprocess.Popen[str]:
        filed = in_file or {}
        (copy / ".env").write_text("".join(f"{name}={value}\n" for name, value in filed.items()))
        environment = clean_environment() | NO_RUNPOD
        environment |= {"SYNTONE_FOLDER": str(folder), "SYNTONE_PORT": port} | settings
        run = subprocess.Popen(
            ["make", command],
            cwd=copy,
            env={name: value for name, value in environment.items() if name not in filed},
            stdin=terminal,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            start_new_session=True,
        )
        started.append(run)
        return run

    yield start
    for run in started:
        if run.poll() is None:
            os.killpg(run.pid, signal.SIGTERM)
        run.communicate(timeout=20)
    os.close(terminal)
    os.close(keyboard)


def address(run: subprocess.Popen[str]) -> str:
    return address_in(until_it_serves(run)[0])


def opened(run: subprocess.Popen[str]) -> httpx2.Client:
    """A browser that came by the link."""
    return come_by(until_it_serves(run)[0])


def test_one_command_builds_the_app_makes_the_library_and_serves_both(
    start: Start, tmp_path: Path
) -> None:
    folder = tmp_path / "music"
    folder.mkdir()

    app = opened(start(folder))

    page = app.get("/library")
    assert page.status_code == 200
    script = re.search(r'src="(/assets/[^"]+\.js)"', page.text)
    assert script, page.text
    assert "Places" in app.get(script[1]).text

    there = {entry.name for entry in folder.iterdir()}
    # The log of SQLite is beside the database while the server runs: docs/library.md.
    assert there - {"syntone.db-shm", "syntone.db-wal"} == {".web-key", "library", "syntone.db"}
    assert list((folder / "library").iterdir()) == []
    with closing(sqlite3.connect(folder / "syntone.db")) as database:
        assert database.execute("SELECT * FROM meta").fetchall() == [(len(UPGRADES),)]


def test_it_listens_on_127_0_0_1_only(start: Start, tmp_path: Path) -> None:
    app = address(start(tmp_path))
    port = int(app.rsplit(":", 1)[1])

    assert app == f"http://127.0.0.1:{port}"
    socket.create_connection(("127.0.0.1", port), timeout=2).close()
    with pytest.raises(OSError):  # an address of this machine too, which "everywhere" would hold
        socket.create_connection(("127.0.0.2", port), timeout=2).close()


def test_a_database_it_cannot_use_is_named_and_nothing_starts(start: Start, tmp_path: Path) -> None:
    (tmp_path / "syntone.db").write_text("no database\n" * 100)

    said, _ = start(tmp_path).communicate(timeout=60)

    assert f"{tmp_path / 'syntone.db'} is not a Syntone library" in said
    assert "Traceback" not in said
    assert "http://" not in said


def test_a_wrong_setting_is_named_and_nothing_is_made(start: Start, tmp_path: Path) -> None:
    said, _ = start(tmp_path / "music", port="many").communicate(timeout=60)

    assert "SYNTONE_PORT is 'many'" in said
    assert "Traceback" not in said
    assert not (tmp_path / "music").exists()


def test_practice_makes_tracks_in_a_library_of_its_own_and_never_rents_or_opens_the_real_one(
    start: Start, tmp_path: Path
) -> None:
    folder = tmp_path / "music"
    # Its packages are new, so that numba compiles librosa's functions: sooner when not optimised.
    settings = {"SYNTONE_PRACTICE_SPEED": "1200", "NUMBA_OPT": "0"}
    app = opened(start(folder, command="practice", in_file=RENTING, **settings))
    preset = app.get("/api/presets").json()[0]
    track = {name: value for name, value in preset.items() if name != "name"}
    batch = {
        # The greatest: a quick clock comes to a small one while the audio packages load.
        "limit": 5,
        "highest_price": 0.3,
        "tracks": [track | {"preset": preset["name"], "length": 10, "count": 1}],
    }

    assert app.post("/api/session", json=batch).status_code == 201

    until(lambda: app.get("/api/session").json()["session"]["over"], 60)
    session = app.get("/api/session").json()["session"]
    assert (session["ending"], session["tracks"][0]["state"]) == ("done", "made")
    assert session["gpu"] == "Pretend GPU"
    assert not folder.exists()
    with open_library(tmp_path / "music-practice") as library:
        assert [track.id for track in library.tracks()] == [session["tracks"][0]["track"]]


def test_ctrl_c_ends_it_with_the_gpu_released(start: Start, tmp_path: Path) -> None:
    """A terminal sends it to make, to uv and to the app, all at once."""
    run = start(tmp_path / "music", command="practice", SYNTONE_PRACTICE_SPEED="100")
    app = opened(run)
    preset = app.get("/api/presets").json()[0]
    asked = {name: value for name, value in preset.items() if name != "name"}
    batch = {"limit": 5, "highest_price": 0.3, "tracks": [asked | {"preset": None, "count": 1}]}
    assert app.post("/api/session", json=batch).status_code == 201
    until(lambda: app.get("/api/session").json()["session"]["state"] == "running")

    os.killpg(run.pid, signal.SIGINT)

    said, _ = run.communicate(timeout=20)
    assert "Releasing the GPU" in said
    assert "not confirmed" not in said
    with open_sessions(tmp_path / "music-practice") as sessions:
        session = sessions.newest()
    assert session and (session.state, session.ending) == ("released", "quit")


def test_outside_practice_nothing_can_be_rented(start: Start, tmp_path: Path) -> None:
    app = address(start(tmp_path))

    offers = httpx2.get(f"{app}/api/offers").json()

    assert offers["offers"] == []
    assert "make practice" in offers["why_none"]
    news = httpx2.get(f"{app}/api/session").json()
    assert news.pop("revision") and news.pop("most")
    assert news == {
        "practice": False,
        "release": NOT_RENTED,
        "session": None,
        "new_tracks": 0,
    }


def test_it_takes_settings_from_the_env_file_beside_it_and_the_environment_goes_first(
    copy: Path, tmp_path: Path
) -> None:
    (copy / ".env").write_text("SYNTONE_RENT=yes, please\nSYNTONE_PORT=many\n")
    environment = clean_environment() | {"SYNTONE_FOLDER": str(tmp_path), "SYNTONE_PORT": "0"}
    del environment["SYNTONE_RENT"]

    run = subprocess.run(
        ["make", "start"], cwd=copy, env=environment, capture_output=True, text=True, timeout=60
    )

    assert "SYNTONE_RENT is 'yes, please'" in run.stderr
    assert "Traceback" not in run.stderr


@pytest.mark.parametrize(
    ("command", "comes_to"),
    [
        (["start"], "the web app is not built"),
        (["sample", "."], "has a library already"),
        (["import", "no-such-folder"], "there is no folder no-such-folder"),
    ],
)
def test_only_the_makefile_names_the_env_file(
    copy: Path, command: list[str], comes_to: str
) -> None:
    """So only `make start` and `make practice` have the key and the switch that are in it."""
    (copy / ".env").write_text("SYNTONE_PORT=many\n")
    (copy / "syntone.db").touch()

    run = subprocess.run(
        [sys.executable, "-m", "syntone", *command],
        cwd=copy,
        env=clean_environment() | {"PYTHONPATH": str(copy / "src")},
        capture_output=True,
        text=True,
    )

    assert comes_to in run.stderr  # it came past the settings
