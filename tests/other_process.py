"""A process like Syntone's server, for tests that end it in the middle of its work.

It has a `RunPodGpu`, and does what it is told on its stdin, one JSON line after the other: the name
of an action and what it is to have. It says `done`, or the error with its text; what a log would
have of the error, all that led to it, goes to stderr.
"""

import json
import os
import signal
import subprocess
import sys
import time
import traceback
from collections.abc import Callable
from dataclasses import asdict
from pathlib import Path

from fake_runpod import KEY
from gpu_contract import rent
from syntone.gpu import GpuError, Order, runpod


class OtherServer:
    """`shrunk` are the timings of `syntone.gpu.runpod` that are shorter in it."""

    def __init__(self, folder: Path, api: str, **shrunk: float) -> None:
        self._process = subprocess.Popen(
            [sys.executable, __file__, folder, api, json.dumps(shrunk)],
            env=os.environ | {"PYTHONPATH": os.pathsep.join(sys.path)},
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            text=True,
            start_new_session=True,  # as if in a terminal of its own
        )

    def start(self, action: str, *what: object) -> None:
        """It does not wait for the end of the action."""
        assert self._process.stdin
        self._process.stdin.write(json.dumps([action, *what], default=_plain) + "\n")
        self._process.stdin.flush()

    def says(self) -> str:
        assert self._process.stdout
        return self._process.stdout.readline().strip()

    def do(self, action: str, *what: object) -> None:
        self.start(action, *what)
        assert self.says() == "done"

    def end(self, number: signal.Signals = signal.SIGKILL) -> None:
        """Send the signal as a terminal does: to the process and all of its group."""
        if self._process.poll() is None:
            os.killpg(self._process.pid, number)
        self._process.communicate(timeout=30)


def helper_of(folder: Path) -> int:
    """The process that holds the GPU, as the log in the music folder names it."""
    *_, last = (
        line.split()
        for line in (folder / ".gpunit/log").read_text().splitlines()
        if " helper " in line
    )
    return int(last[-1])


def wait_until(true: Callable[[], object], seconds: float = 30) -> None:
    end = time.monotonic() + seconds
    while not true():
        assert time.monotonic() < end, "it did not come"
        time.sleep(0.02)


def _plain(what: object) -> object:
    return asdict(what) if isinstance(what, Order) else str(what)


def _main(folder: str, api: str, shrunk: str) -> None:
    for name, seconds in json.loads(shrunk).items():
        assert hasattr(runpod, name)
        setattr(runpod, name, seconds)
    gpu = runpod.RunPodGpu(KEY, Path(folder), may_rent=True, api=api)
    actions = {
        "rent": lambda: rent(gpu),
        "make": lambda order: gpu.make(Order(**order)),
        "copy": lambda id, to: gpu.copy(id, Path(to)),
        "release": gpu.release,
        "release what may be lost": lambda: gpu.release(lost=True),
    }
    for line in sys.stdin:
        action, *what = json.loads(line)
        try:
            actions[action](*what)
        except GpuError as wrong:
            traceback.print_exc()
            print(f"{type(wrong).__name__}: {wrong}", flush=True)
        else:
            print("done", flush=True)


if __name__ == "__main__":
    _main(*sys.argv[1:])
