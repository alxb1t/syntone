"""The app, in this process or as one of its own, and a client that came by its link. That one may
write, as the operator's browser may."""

import os
import re
import subprocess
import sys
from collections.abc import Callable, Generator
from contextlib import contextmanager
from functools import partial
from pathlib import Path
from threading import Timer
from typing import Any

import httpx2
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from copies import clean_environment
from fake_runpod import KEY
from session_scenarios import until
from syntone.server.door import link

HERE = "http://127.0.0.1:8787"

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


def browser(app: FastAPI, **more: Any) -> TestClient:
    """It has opened the link of this app. A bare `TestClient` can read, and is refused a write."""
    client = TestClient(app, base_url=HERE, **more)
    assert client.get(link(app, HERE), follow_redirects=False).cookies
    return client


def come_by(link: str) -> httpx2.Client:
    """The same for an app that is a process of its own: the link that it has said."""
    client = httpx2.Client(base_url=address_in(link))
    assert client.get(link).cookies
    return client


def address_in(link: str) -> str:
    return link.partition("/?")[0]


class App:
    """A running server."""

    def __init__(self, process: subprocess.Popen[str]) -> None:
        self.process = process
        self.link, self.said = until_it_serves(process)
        self.browser = come_by(self.link)  # it may write
        self.address = address_in(self.link)

    def session(self) -> dict:
        return httpx2.get(f"{self.address}/api/session").json()["session"]

    def release(self) -> dict:
        """What the news say of the release of the GPU."""
        return httpx2.get(f"{self.address}/api/session").json()["release"]

    def post(self, address: str, **asked: object) -> None:
        assert self.browser.post(address, json=asked).is_success

    def signal(self, number: int) -> None:
        """As a terminal sends it: to the process and to all of its group."""
        os.killpg(self.process.pid, number)

    def says(self, words: str, seconds: float = 30) -> None:
        """Wait for a line with these words. One that does not come in time ends the app."""
        assert self.process.stdout
        late = Timer(seconds, self.process.kill)
        late.start()
        try:
            for line in self.process.stdout:
                self.said += line
                if words in line:
                    return
        finally:
            late.cancel()
        pytest.fail(f"it ended without saying {words!r}:\n{self.said}")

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
    """Wait until the app is there and a session can begin. Gives the link that it says, and all
    that it said until then."""
    said = ""
    assert process.stdout
    for line in process.stdout:
        said += line
        if found := re.fullmatch(r"Open Syntone: (\S+)\n", line):
            # Each start asks for a release first, and refuses a session until that is over.
            until(partial(_asks_for_no_release, address_in(found[1])))
            return found[1], said
    pytest.fail(f"it ended without saying where it is:\n{said}")


def _asks_for_no_release(address: str) -> bool:
    return not httpx2.get(f"{address}/api/session").json()["release"]["asking"]
