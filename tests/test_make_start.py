"""`make start` is the one command that starts the app. It is run on a copy of the project."""

import os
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
from syntone.database import UPGRADES

type Start = Callable[..., subprocess.Popen[str]]


@pytest.fixture
def start(copy: Path) -> Iterator[Start]:
    """Runs `make start`, with a music folder and a port, and stops it after the test."""
    started: list[subprocess.Popen[str]] = []

    def start(folder: Path, port: str = "0") -> subprocess.Popen[str]:
        run = subprocess.Popen(
            ["make", "start"],
            cwd=copy,
            env=clean_environment() | {"SYNTONE_FOLDER": str(folder), "SYNTONE_PORT": port},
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


def address(run: subprocess.Popen[str]) -> str:
    """Where the app says it is, once it is there."""
    assert run.stdout
    said = ""
    for line in run.stdout:
        said += line
        if found := re.search(r"Uvicorn running on (http://[\w.]+:\d+)", line):
            return found[1]
    pytest.fail(f"it ended without saying where it is:\n{said}")


def test_one_command_builds_the_app_makes_the_library_and_serves_both(
    start: Start, tmp_path: Path
) -> None:
    folder = tmp_path / "music/syntone"

    app = address(start(folder))

    page = httpx2.get(f"{app}/library")
    assert page.status_code == 200
    script = re.search(r'src="(/assets/[^"]+\.js)"', page.text)
    assert script, page.text
    assert "Places" in httpx2.get(app + script[1]).text

    assert sorted(entry.name for entry in folder.iterdir()) == ["library", "syntone.db"]
    assert list((folder / "library").iterdir()) == []
    with closing(sqlite3.connect(folder / "syntone.db")) as database:
        assert database.execute("SELECT * FROM meta").fetchall() == [(len(UPGRADES),)]


def test_it_listens_on_127_0_0_1_only(start: Start, tmp_path: Path) -> None:
    app = address(start(tmp_path / "music"))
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
def test_only_make_start_opens_the_env_file(copy: Path, command: list[str], comes_to: str) -> None:
    """So nothing else, a test least of all, has the key and the switch that are in it."""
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
