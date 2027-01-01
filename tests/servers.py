"""The app as a process of its own, for tests that start it."""

import os
import re
import subprocess
import sys
from collections.abc import Callable, Generator
from contextlib import contextmanager
from pathlib import Path

import httpx2
import pytest

from copies import clean_environment
from fake_runpod import KEY
from session_scenarios import until

# The server without a built web app. What a test changes in it comes in the place of `{}`.
SERVER = """
import sys
from pathlib import Path
from syntone import __main__ as app
{}
app.BUILT = Path(sys.argv.pop(1))
app.main()
"""

# Such a change: the address of the fake RunPod in the place of the real one's.
FAKED = """
from functools import partial
from syntone.gpu import choose
choose.RunPodGpu = partial(choose.RunPodGpu, api={!r})
"""
RENTING = {"SYNTONE_RENT": "1", "RUNPOD_API_KEY": KEY}


class App:
    """A running server."""

    def __init__(self, process: subprocess.Popen[str]) -> None:
        self.process = process
        self.address, self.said = until_it_serves(process)

    def session(self) -> dict:
        return httpx2.get(f"{self.address}/api/session").json()["session"]

    def release(self) -> dict:
        """What the news say of the release of the GPU."""
        return httpx2.get(f"{self.address}/api/session").json()["release"]

    def post(self, address: str, **asked: object) -> None:
        assert httpx2.post(self.address + address, json=asked).is_success

    def signal(self, number: int) -> None:
        """As a terminal sends it: to the process and to all of its group."""
        os.killpg(self.process.pid, number)

    def ended(self, seconds: float = 20) -> str:
        """All that it said, once it has ended."""
        rest, _ = self.process.communicate(timeout=seconds)
        return self.said + rest


@contextmanager
def apps(place: Path, built: Path | None = None) -> Generator[Callable[..., App]]:
    """Starts the app with a change and these settings, on the music folder `music` in `place`. That
    is empty at first. The settings are in the environment, and those `in_file` in a file as `make
    start` names it. `built` is the web app, else an empty page."""
    (place / "music").mkdir(exist_ok=True)
    if not built:
        built = place / "dist"
        (built / "assets").mkdir(parents=True)
        (built / "index.html").touch()
    started: list[subprocess.Popen[str]] = []

    def start(change: str = "", in_file: dict[str, str] | None = None, **settings: str) -> App:
        filed = in_file or {}
        (place / ".env").write_text("".join(f"{name}={value}\n" for name, value in filed.items()))
        usual = {"SYNTONE_PORT": "0", "SYNTONE_FOLDER": str(place / "music")}
        environment = clean_environment() | usual | settings
        command = [sys.executable, "-c", SERVER.format(change), str(built), "start"]
        started.append(
            subprocess.Popen(
                [*command, "--env-file", str(place / ".env")],
                env={name: value for name, value in environment.items() if name not in filed},
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                start_new_session=True,
            )
        )
        return App(started[-1])

    try:
        yield start
    finally:
        for process in started:
            if process.poll() is None:
                process.kill()
            process.communicate()


def until_it_serves(process: subprocess.Popen[str]) -> tuple[str, str]:
    """Wait until the app is there and a session can begin. Gives its address, and all that it said
    until then."""
    said = ""
    assert process.stdout
    for line in process.stdout:
        said += line
        if found := re.search(r"Uvicorn running on (http://[\w.]+:\d+)", line):
            # Each start asks for a release first, and refuses a session until that is over.
            until(lambda: not httpx2.get(f"{found[1]}/api/session").json()["release"]["asking"])
            return found[1], said
    pytest.fail(f"it ended without saying where it is:\n{said}")
