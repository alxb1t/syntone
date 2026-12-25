"""The server's end of the helper, the process in `__main__.py` that holds the rented GPU."""

import json
import os
import subprocess
import sys
from contextlib import suppress
from pathlib import Path
from queue import Empty, SimpleQueue
from threading import Thread
from typing import Any

KEY_NAME = "RUNPOD_API_KEY"


class Helper:
    """It starts at once with its task, and releases the GPU when this process ends, in any way.
    `folder` is the music folder: gpunit's files are in its `.gpunit`, and the helper's log."""

    def __init__(self, folder: Path, task: dict[str, Any]) -> None:
        files = folder / ".gpunit"
        files.mkdir(mode=0o700, parents=True, exist_ok=True)
        # The key goes through the pipe: other programs can read arguments and environments.
        environment = {name: value for name, value in os.environ.items() if name != KEY_NAME}
        with (files / "log").open("a") as log:
            self._process = subprocess.Popen(
                [sys.executable, "-P", "-m", "syntone.gpu.runpod"],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=log,
                env=environment,
                start_new_session=True,  # Ctrl-C in the terminal is for the server alone
                text=True,
            )
        self._events: SimpleQueue[dict[str, Any] | None] = SimpleQueue()
        Thread(target=self._read, daemon=True).start()
        assert self._process.stdin
        with suppress(BrokenPipeError):  # it is over already, and its log says why
            self._process.stdin.write(json.dumps(task | {"folder": str(folder)}) + "\n")
            self._process.stdin.flush()

    def event(self, seconds: float) -> dict[str, Any]:
        """The next that it says, or nothing at all: it has ended, or the time is over."""
        try:
            event = self._events.get(timeout=max(0, seconds))
        except Empty:
            return {}
        if event is None:
            self._events.put(None)  # for the next that asks
        return event or {}

    @property
    def over(self) -> bool:
        return self._process.poll() is not None

    def keep_log(self) -> None:
        """Have it write the GPU's own log into its own, before the GPU is gone. It does not wait
        for that, but a release that comes next does."""
        assert self._process.stdin
        with suppress(BrokenPipeError, ValueError):  # it is over, or was let go meanwhile
            self._process.stdin.write("log\n")
            self._process.stdin.flush()

    def let_go(self) -> None:
        """Have it release the GPU and end. It does not wait for that."""
        assert self._process.stdin
        with suppress(BrokenPipeError):
            self._process.stdin.close()

    def ended(self, seconds: float) -> bool:
        """Wait for its end, this long at most."""
        try:
            self._process.wait(seconds)
        except subprocess.TimeoutExpired:
            return False
        return True

    def _read(self) -> None:
        assert self._process.stdout
        with self._process.stdout as said:
            for line in said:
                self._events.put(json.loads(line))
        self._events.put(None)


def may_be_rented(folder: Path) -> bool:
    """Whether a GPU was rented and its release is not confirmed, by whatever process. gpunit writes
    `pending` before it asks for a pod and `pod` once it has one, and removes them after the end."""
    return any((folder / ".gpunit" / name).exists() for name in ("pending", "pod"))
