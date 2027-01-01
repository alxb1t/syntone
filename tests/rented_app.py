"""The whole app on the code for the real GPU, against the fake RunPod: for the browser test that
goes from the presets to the last verdict. After `make web-build`, with `image` in PYTHONPATH:

    rented_app.py <folder>      a new one, for all that it makes; `music` in it is the music folder

It says a line of JSON, a `Report`, once the app is there; one for each line on its stdin; and a
last one at its end, when the app has quit. What a line on its stdin can have is in `_change`; `{}`
changes nothing.

It ends with its stdin, or by a signal. Then no process and no pod is left. That is why it is two
processes: the first has nothing but the pipe to the second, which ends as soon as the first is
gone, in whatever way.
"""

import json
import os
import signal
import subprocess
import sys
from contextlib import suppress
from dataclasses import asdict, dataclass
from http.client import HTTPConnection, HTTPException
from pathlib import Path
from typing import Any

from fake_runpod import KEY, FakeRunPod
from servers import FAKED, RENTING, App, apps
from syntone.gpu.runpod import RunPodGpu

TESTS = Path(__file__).parent
BUILT = TESTS.parent / "web/dist"


@dataclass
class Rented:
    """A pod that was created, whether or not it is there still."""

    gpu: str
    stops_after: int  # seconds, as it was asked for
    deleted: bool


@dataclass
class Report:
    address: str  # of the app
    link: str  # that it says, for a browser that is to write
    runpod: str  # the address that the app has for RunPod
    heard: list[str]  # each call that came there
    rented: list[Rented]
    # What the program on each GPU that is there now answers to who has not the secret of its
    # rental, when it is asked how it is: an HTTP status.
    strangers: list[int]
    outside: list[str]  # each other machine that the app has tried to reach, in vain


def alone(folder: Path) -> dict[str, str]:
    """For the environment of a program: it reaches this machine only. `outside` says what else it
    tried."""
    return {
        "PYTHONPATH": str(TESTS / "this_machine_only"),
        "OUTSIDE": str(folder / "outside"),
    }


def outside(folder: Path) -> list[str]:
    try:
        return (folder / "outside").read_text().splitlines()
    except FileNotFoundError:
        return []


def _serve(folder: Path) -> None:
    for number in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        signal.signal(number, lambda *_: None)  # the end of its stdin is what ends it
    with FakeRunPod(folder / "fake") as runpod:
        os.environ |= runpod.environment | alone(folder)

        def report(app: App) -> None:
            rented = [
                Rented(
                    gpu=pod.asked["gpu"]["id"],
                    stops_after=int(pod.asked["env"]["GPUNIT_CEILING"]),
                    deleted=pod.id not in runpod.pods,
                )
                for pod in runpod.created
            ]
            said = Report(
                address=app.address,
                link=app.link,
                runpod=runpod.url,
                heard=runpod.heard,
                rented=rented,
                strangers=_strangers(runpod),
                outside=outside(folder),
            )
            with suppress(BrokenPipeError):  # nobody listens any more
                print(json.dumps(asdict(said)), flush=True)

        with apps(folder, BUILT) as start:
            app = start(FAKED.format(runpod.url), RENTING)
            try:
                report(app)
                for line in sys.stdin:
                    _change(runpod, **json.loads(line))
                    report(app)
            finally:
                app.signal(signal.SIGTERM)
                with suppress(subprocess.TimeoutExpired):
                    app.ended(60)
                # As a rule nothing is rented any more. After a crash the helper still releases it.
                RunPodGpu(KEY, folder / "music", api=runpod.url).release()
                report(app)


def _strangers(runpod: FakeRunPod) -> list[int]:
    answers = []
    for pod in list(runpod.pods.values()):
        connection = HTTPConnection("127.0.0.1", pod.port, timeout=30)
        with suppress(OSError, HTTPException):  # it was deleted a moment ago
            connection.request("GET", "/")
            answers.append(connection.getresponse().status)
        connection.close()
    return answers


def _change(
    runpod: FakeRunPod, cards: dict[str, dict[str, Any]] | None = None, holds: str | None = None
) -> None:
    """`cards` is what RunPod says of its GPUs from now on: `{"NVIDIA RTX A4500": {"price": 0.2,
    "in_stock": false}}`. `holds` is the step that does not end until the next change of it:
    `starting`, `copying` (which Syntone gives up after 20 seconds) or an empty text for none."""
    for name, changes in (cards or {}).items():
        for what, value in changes.items():
            assert hasattr(runpod.cards[name], what)
            setattr(runpod.cards[name], what, value)
    if holds is not None:
        assert holds in ("starting", "copying", "")
        runpod.faults.unreachable = holds == "starting"
        if holds == "copying":
            runpod.stall_the_tunnel()
        else:
            runpod.let_the_tunnel_go_on()


def _hold(folder: str) -> None:
    """Passes its stdin on, and waits for the end of the process that does the work."""
    for number in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        signal.signal(number, lambda *_: sys.exit())
    command = [sys.executable, __file__, folder, "serve"]
    with subprocess.Popen(command, stdin=subprocess.PIPE, start_new_session=True) as process:
        assert process.stdin
        with suppress(BrokenPipeError), process.stdin as pipe:
            for line in sys.stdin.buffer:
                pipe.write(line)
                pipe.flush()
    sys.exit(process.returncode)


if __name__ == "__main__":
    if sys.argv[2:]:
        _serve(Path(sys.argv[1]))
    else:
        _hold(sys.argv[1])
