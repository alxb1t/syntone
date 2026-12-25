"""The helper: a process that rents one GPU and holds it, or releases what an earlier one left.

It is a process of its own because gpunit opens a session on a main thread only, and because it
outlives a server that crashes. The server's end of it is `helper.py`. The first line on its stdin
is the task, as JSON, with the key. The line `log` asks for the GPU's own log, to be kept in the one
here. The end of its stdin says to release the GPU: the server closed it, or is gone. On stdout it
says in JSON lines what has happened:

    {"gpu": …}                   it is rented, and costs money from now on
    {"port": …}                  the tunnel to the runner is open, at this port of this machine
    {"ended": …, "why": …}       it ended by itself: the name of the error in `syntone.gpu`

Whether something may still be rented is in gpunit's own files in the music folder, not in what it
says: they are right also after a crash. gpunit's lines and all errors go to stderr, a log file.
"""

import json
import os
import re
import signal
import socket
import sys
import threading
import time
import traceback
from contextlib import suppress
from dataclasses import replace
from pathlib import Path
from types import FrameType
from typing import IO
from urllib.request import Request

import gpunit
from gpunit import library, lifecycle, log, runpod
from gpunit.provider import Unplaceable
from gpunit.spec import Port, Spec
from gpunit.state import State

from syntone.gpu.runpod import money, remote

GPU_LOG = 200  # the last lines of the GPU's own log that are looked at, and kept
ENDED = re.compile(r"\S+ the command (exited|could not start)\b")  # boot.py says it, after the time
NO_CAPACITY, NO_FIT = 4, 5  # gpunit's exit codes for: no GPU is free, none is cheap enough


def main() -> None:
    signal.signal(signal.SIGTERM, _let_go)  # until gpunit has its own: nothing is rented yet
    server, events = _own_pipes()
    task = json.loads(server.readline())
    runpod.API = task["api"]
    provider = _RunPod(task["key"], events)
    state = State(Path(task["folder"]))
    spec = Spec(
        "syntone",
        task["image"],
        gpus=(),
        vram_gb=20,
        ceiling_s=0,
        disk_gb=money.DISK,
        cuda="12.8",  # the one that the image's PyTorch is built for
    )
    if rental := task.get("rent"):
        port = Port(remote=remote.PORT, local=_free_port())
        spec = replace(spec, **rental, ports=(port,))
        _watch(server, provider, state)
        _give_up(task["answer_by"], provider, state, events)
        _rent(spec, provider, state, events, task["look_every"])
    else:
        _remember(state, released=lifecycle.down(spec, provider, state) == 0)


class _Events:
    def __init__(self, pipe: int) -> None:
        self._pipe = pipe

    def tell(self, **event: object) -> None:
        with suppress(OSError):  # nobody listens any more, and the GPU is still to be released
            os.write(self._pipe, json.dumps(event).encode() + b"\n")


class _RunPod(runpod.RunPod):
    """gpunit's own way to RunPod. It tells which GPU was rented, at the moment it is."""

    def __init__(self, key: str, events: _Events) -> None:
        super().__init__({"RUNPOD_API_KEY": key})
        self._events = events
        self.creating = threading.Lock()  # held while it is decided whether a GPU is asked for
        self.created = False  # one was asked for, whatever came of it
        self.may_be_rented = False
        self.rented = ""  # the name of the one that was rented
        self.too_late = False  # to ask for another, or to say that there is none
        self._stop_at = ""

    def create(self, spec: Spec, gpu: str, pubkey: str, ceiling_s: int, *, nonce: str) -> str:
        with self.creating:
            if self.too_late:
                raise Unplaceable("the time for an answer is over")
            self.created = self.may_be_rented = True
        self._stop_at = log.utc(money.STARTING + ceiling_s)
        try:
            self.rented = super().create(spec, gpu, pubkey, ceiling_s, nonce=nonce)
        except Unplaceable:
            self.may_be_rented = False
            raise
        self._events.tell(gpu=gpu)
        return self.rented

    def _request(self, method: str, path: str, body: object = None) -> Request:
        """gpunit does not know RunPod's own stop time: it is added to what it asks for."""
        if (method, path) == ("POST", "/pods") and isinstance(body, dict):
            body = body | {"stopAt": self._stop_at}
        return super()._request(method, path, body)


class _ProgramEnded(Exception):
    """What the GPU was rented for does not run any more. The text is the last that it said."""


def _rent(spec: Spec, provider: _RunPod, state: State, events: _Events, look_every: float) -> None:
    try:
        with library.open_session(spec, provider, state, _log) as session:
            events.tell(port=session.port(remote.PORT))
            while True:  # until a signal comes, or gpunit loses the tunnel
                time.sleep(look_every)
                _look(provider)
    except gpunit.Interrupted:
        pass  # released, as the server wanted it
    except gpunit.TeardownFailed as failed:
        _remember(state, released=False)
        events.tell(ended="GpuFailed", why=str(failed.__cause__ or failed))
    except Exception as wrong:  # gpunit refused or lost an answer, or the disk is full
        traceback.print_exception(wrong)
        no_stock = isinstance(wrong, gpunit.Refused) and wrong.code in (NO_CAPACITY, NO_FIT)
        if no_stock and provider.too_late:
            events.tell(ended="GpuFailed", why="RunPod was too slow to say that none is free")
            return
        ended = "GpuFailed" if provider.may_be_rented else "NoStock" if no_stock else "CannotRent"
        events.tell(ended=ended, why=str(wrong))


def _look(provider: _RunPod) -> None:
    """Ends with _ProgramEnded when boot.py says so in the GPU's log. It stops the GPU a minute
    later, and then the log is gone."""
    lines = provider.log(provider.rented, tail=GPU_LOG)
    for number, line in enumerate(lines):
        if ENDED.match(line):
            _keep(lines)
            last = log.clean(lines[number - 1] if number else line).strip()
            raise _ProgramEnded(f"the program on it has ended: {last[:300]}")


def _keep(lines: list[str]) -> None:
    for line in lines:
        _log(f"on the GPU: {log.clean(line)}")


def _remember(state: State, released: bool) -> None:
    """When RunPod did not confirm the release, leave a file that says so. gpunit has kept one, but
    for a pod that is deleted while the list of the others could not be read."""
    if not released and not state.pod.exists():
        state.mark_pending()


def _give_up(at: float, provider: _RunPod, state: State, events: _Events) -> None:
    """At this moment, end when no GPU was asked for yet, however long RunPod or gpunit still take.
    The clock counts for all processes of the machine."""

    def give_up() -> None:
        with provider.creating:
            provider.too_late = True
            if provider.created:
                return
            events.tell(ended="CannotRent", why="RunPod takes too long to answer")
            if state.began:  # gpunit has marked it a moment ago, but nothing was asked for
                state.clear_pending()
            os._exit(0)

    timer = threading.Timer(max(0, at - time.monotonic()), give_up)
    timer.daemon = True
    timer.start()


def _watch(server: IO[str], provider: _RunPod, state: State) -> None:
    """From now on, do what the server says, and release the GPU once it wants that, or is gone."""
    main = threading.get_ident()

    def watch() -> None:
        for _ in server:  # there is one thing that it can say
            _keep(provider.log(provider.rented, tail=GPU_LOG))
        # While RunPod is asked for a pod, nobody knows its name: wait until gpunit has it.
        while state.pending.exists():
            time.sleep(0.05)
        signal.pthread_kill(main, signal.SIGTERM)

    threading.Thread(target=watch, daemon=True).start()


def _let_go(number: int, frame: FrameType | None) -> None:
    sys.exit()


def _own_pipes() -> tuple[IO[str], _Events]:
    """The two pipes to the server, kept from the programs that gpunit starts: they get nothing to
    read, and what they print goes to the log."""
    server, events = os.dup(0), os.dup(1)
    nothing = os.open(os.devnull, os.O_RDONLY)
    os.dup2(nothing, 0)
    os.dup2(2, 1)
    return os.fdopen(server), _Events(events)


def _free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


def _log(line: str) -> None:
    with suppress(OSError):
        print(line, file=sys.stderr, flush=True)


if __name__ == "__main__":
    main()
