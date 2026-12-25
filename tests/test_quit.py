"""Quitting releases the GPU, and the next start says what was made: the real server process, and
the signals it gets."""

import signal
import subprocess
import sys
import threading
import time
from collections.abc import Callable, Iterator
from pathlib import Path

import httpx2
import pytest

from copies import clean_environment
from servers import until_it_serves
from session_scenarios import states, stored, until

# The server without a built web app, and with a clock so quick that a session takes seconds. A
# release that is never confirmed is no scenario: `{}` can make one.
SERVER = """
import sys
from pathlib import Path
from syntone import __main__ as app
{}
app.BUILT = Path(sys.argv.pop(1))
app.main()
"""
NEVER_CONFIRMED = """
from dataclasses import replace
from syntone.gpu import pretend
pretend.PRACTICE = replace(pretend.PRACTICE, releasing=0.1)
pretend.SCENARIOS = (pretend.Scenario(
    name="never", takes=pretend.PRACTICE, unconfirmed_releases=1_000_000), )
from syntone.gpu import choose
choose.SCENARIOS = pretend.SCENARIOS
"""

type Start = Callable[..., "App"]


class App:
    """A running server."""

    def __init__(self, process: subprocess.Popen[str]) -> None:
        self.process = process
        self.address, self.said = until_it_serves(process)

    def session(self) -> dict:
        return httpx2.get(f"{self.address}/api/session").json()["session"]

    def post(self, address: str, **asked: object) -> None:
        assert httpx2.post(self.address + address, json=asked).is_success

    def signal(self, number: int) -> None:
        self.process.send_signal(number)

    def ended(self, seconds: float = 20) -> str:
        """All that it said, once it has ended."""
        rest, _ = self.process.communicate(timeout=seconds)
        return self.said + rest


@pytest.fixture
def start(tmp_path: Path) -> Iterator[Start]:
    (tmp_path / "dist/assets").mkdir(parents=True)
    (tmp_path / "dist/index.html").touch()
    started: list[App] = []

    def start(change: str = "", port: str = "0") -> App:
        app = App(
            subprocess.Popen(
                [sys.executable, "-c", SERVER.format(change), str(tmp_path / "dist"), "start"],
                env=clean_environment()
                | {
                    "SYNTONE_FOLDER": str(tmp_path / "music"),
                    "SYNTONE_PORT": port,
                    "SYNTONE_PRACTICE": "1",
                    "SYNTONE_PRACTICE_SPEED": "300",
                },
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
            )
        )
        started.append(app)
        return app

    yield start
    for app in started:
        if app.process.poll() is None:
            app.process.kill()
        app.process.communicate()


@pytest.fixture
def folder(tmp_path: Path) -> Path:
    return tmp_path / "music-practice"


def make(app: App, *tracks: dict) -> None:
    # A quick clock comes to a small limit soon.
    app.post("/api/session", limit=25, highest_price=0.3, tracks=tracks)


def until_the_second_track_is_made(app: App, scenario: str = "The spend limit") -> None:
    """The first is made in a moment. The second is never done, or in the scenario `Quit mid-batch`
    would take a while."""
    httpx2.put(f"{app.address}/api/practice", json={"chosen": scenario})
    make(app, SHORT, ASKED | {"count": 2})
    until(lambda: app.session()["steps"][-1] | {"started": 0} == MAKING_THE_SECOND)


ASKED = {
    "preset": None,
    "prompt": "soft kick",
    "category": "Electronic",
    "mood": "Steady",
    "tempo": 120,
    "length": 600,
}
SHORT = ASKED | {"length": 10, "count": 1}
MAKING_THE_SECOND = {"name": "making", "track": 2, "started": 0, "ended": None}


@pytest.mark.parametrize(
    ("number", "scenario"),
    [
        (signal.SIGINT, "Quit mid-batch"),
        (signal.SIGTERM, "The spend limit"),
        (signal.SIGHUP, "The spend limit"),
    ],
)
def test_quitting_mid_batch_releases_and_the_next_start_says_how_many_were_made(
    start: Start, folder: Path, number: int, scenario: str
) -> None:
    """Ctrl-C, `kill`, and the terminal's window closed; while a page is open and asks."""
    app = start()
    until_the_second_track_is_made(app, scenario)
    gone = threading.Event()

    def page() -> None:
        with httpx2.Client(base_url=app.address) as client:
            while not gone.is_set():
                try:
                    client.get("/api/session")
                except httpx2.HTTPError:
                    return
                time.sleep(0.01)

    asking = threading.Thread(target=page)
    asking.start()
    try:
        app.signal(number)
        said = app.ended(10)
    finally:
        gone.set()
        asking.join()

    assert "Releasing the GPU" in said
    assert "Traceback" not in said
    assert app.process.returncode in (0, -signal.SIGTERM)  # also while a track is measured
    session = stored(folder)
    assert (session.state, session.ending, session.steps[-1].name) == (
        "released",
        "quit",
        "releasing",
    )

    app = start()
    until(lambda: app.session()["over"])
    shown = app.session()
    assert (shown["state"], shown["ending"], shown["why"]) == ("released", "quit", None)
    assert [track["state"] for track in shown["tracks"]] == ["made", "not made", "not made"]
    assert shown["tracks"][0]["name"]
    # What is missing can be asked for again, as it was.
    assert {name: shown["tracks"][2][name] for name in ASKED} == ASKED


def test_after_a_crash_the_next_start_releases_and_says_how_many_were_made(
    start: Start, folder: Path
) -> None:
    app = start()
    until_the_second_track_is_made(app)

    app.signal(signal.SIGKILL)
    app.ended()
    assert stored(folder).state == "running"

    app = start()
    until(lambda: app.session()["over"])
    assert (stored(folder).state, stored(folder).ending) == ("released", "quit")
    assert states(stored(folder)) == ["made", "not made", "not made"]


@pytest.mark.parametrize("port", ["another", "the same"])
def test_another_start_while_it_runs_says_so_and_leaves_its_gpu_alone(
    start: Start, folder: Path, port: str
) -> None:
    app = start()
    until_the_second_track_is_made(app)

    with pytest.raises(pytest.fail.Exception) as ended:
        start(port="0" if port == "another" else app.address.rsplit(":", 1)[1])

    said = str(ended.value)
    assert f"syntone: another Syntone runs with the music folder {folder}. Quit it first." in said
    assert "Traceback" not in said
    assert (stored(folder).state, stored(folder).ending) == ("running", None)


def test_with_nothing_rented_it_quits_at_once_and_says_nothing_of_a_gpu(start: Start) -> None:
    app = start()
    # Each start asks for a release, too: that is to be over.
    until(lambda: not httpx2.get(f"{app.address}/api/session").json()["release"]["asking"])

    app.signal(signal.SIGINT)

    said = app.ended(5)
    assert "GPU" not in said
    assert "Traceback" not in said
    assert app.process.returncode == 0


def test_a_release_that_is_not_confirmed_is_tried_a_few_times_and_said(
    start: Start, folder: Path
) -> None:
    app = start(NEVER_CONFIRMED)
    make(app, SHORT)
    until(lambda: app.session()["state"] == "unconfirmed")

    app.signal(signal.SIGTERM)

    assert "The release of the GPU was not confirmed. It may still cost money." in app.ended()
    assert stored(folder).state == "unconfirmed"


def test_a_second_ctrl_c_does_not_wait_for_the_release(start: Start, folder: Path) -> None:
    app = start(NEVER_CONFIRMED.replace("releasing=0.1", "releasing=300_000"))
    make(app, SHORT)
    until(lambda: app.session()["steps"][-1]["name"] == "releasing")
    app.signal(signal.SIGINT)
    time.sleep(0.5)
    assert app.process.poll() is None

    app.signal(signal.SIGINT)

    said = app.ended(5)
    assert "It may still cost money." in said
    assert "Traceback" not in said
    assert stored(folder).ended_at is None


def test_a_folder_that_cannot_be_locked_is_named_and_nothing_is_started(
    start: Start, folder: Path
) -> None:
    """Some network shares have no locks."""
    no_locks = """
import errno, fcntl
def flock(*_):
    raise OSError(errno.ENOTSUP, "Operation not supported")
fcntl.flock = flock
"""
    with pytest.raises(pytest.fail.Exception) as ended:
        start(no_locks)

    said = str(ended.value)
    assert f"syntone: the music folder {folder} cannot be locked" in said
    assert "Operation not supported" in said
    assert "Traceback" not in said
