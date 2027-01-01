"""The server's end of the helper, the process in `__main__.py` that holds the rented GPU."""

import json
import os
import subprocess
import sys
from contextlib import suppress
from pathlib import Path
from queue import Empty, SimpleQueue
from threading import Condition, Thread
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
                bufsize=0,
                start_new_session=True,  # Ctrl-C in the terminal is for the server alone
            )
        self._events: SimpleQueue[dict[str, Any]] = SimpleQueue()
        self._changed = Condition()  # what is below has
        self._refusals = 0  # how many times RunPod did not confirm the release
        self.why_not: str | None = None  # why it did not the last time, when the helper has said it
        self.waits = False  # it has found a GPU of an earlier rental, and stays for the release
        self.finished = False  # it holds no GPU any more that makes tracks; the next event says why
        self._silent = False  # it says nothing any more
        Thread(target=self._read, daemon=True).start()
        self._say(json.dumps(task | {"folder": str(folder)}))

    def event(self, seconds: float) -> dict[str, Any]:
        """The next that it says, or nothing at all: it has ended, or the time is over. The last,
        why it has no GPU any more, is said again and again."""
        try:
            event = self._events.get(timeout=max(0, seconds))
        except Empty:
            return {}
        if not event or "ended" in event:
            self._events.put(event)  # for the next that asks
        return event

    @property
    def over(self) -> bool:
        return self._process.poll() is not None

    def keep_log(self) -> None:
        """Have it write the GPU's own log into its own, before the GPU is gone. It does not wait
        for that, but a release that comes next does."""
        self._say("log")

    def release(self, seconds: float) -> bool:
        """Have it release the GPU, and wait this long at most for RunPod to confirm that. Then it
        ends. When it is not confirmed it waits to be told again, as long as this process lives, and
        `why_not` has the reason that it gave."""
        with self._changed:
            before = self._refusals
            self.why_not = None
            self._say("release")
            self._changed.wait_for(lambda: self._silent or self._refusals > before, seconds)
            return self._silent and self.ended(1)

    def ended(self, seconds: float) -> bool:
        """Wait for its end, this long at most."""
        try:
            self._process.wait(seconds)
        except subprocess.TimeoutExpired:
            return False
        return True

    def _say(self, line: str) -> None:
        assert self._process.stdin
        with suppress(BrokenPipeError):  # it is over already, and its log says why
            self._process.stdin.write(f"{line}\n".encode())

    def _read(self) -> None:
        assert self._process.stdout
        with self._process.stdout as said:
            for line in said:
                event = json.loads(line)
                if "released" in event:
                    with self._changed:
                        self._refusals += 1
                        self.why_not = event.get("why")
                        self._changed.notify_all()
                    continue
                self.waits = self.waits or "waits" in event
                self._events.put(event)
                self.finished = self.finished or "ended" in event
        if not self.finished:  # else what it has said last stays the last
            self._events.put({})
        with self._changed:
            self.finished = self._silent = True
            self._changed.notify_all()
