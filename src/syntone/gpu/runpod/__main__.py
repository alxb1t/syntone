"""The helper: a process that rents one GPU and holds it, or releases what an earlier one left.

It is a process of its own because gpunit opens a session on a main thread only, and because it
outlives a server that crashes. The server's end of it is `helper.py`. The first line on its stdin
is the task, as JSON, with the key. With `known` in it, the music folder has said that a GPU may be
rented; with seconds as `lost`, one may be of which it has nothing, and that is taken to stop itself
within those seconds. With either, RunPod is asked whatever the files say by then. With a GPU to
`rent`, `free` are those that the prices called free a moment before. After it the server can say:

    log        keep the GPU's own log in the one here
    release    release the GPU, now
    its end    the server is gone: release the GPU, again and again until RunPod confirms it

On stdout the helper says in JSON lines what has happened:

    {"gpu": …}                   it is rented, and costs money from now on
    {"port": …}                  the tunnel to the runner is open, at this port of this machine
    {"ended": …, "why": …}       there is no GPU for tracks any more: the error in `syntone.gpu`
    {"released": false, "why": …}    RunPod did not confirm it. It waits for the next `release`
    {"released": true}           nothing is rented any more, or nothing ever was. It ends now

Only the last one says that. An end without it, as by an error or a signal, says nothing.

With `said` in it, `ended` has what RunPod said of a GPU that the prices called free, and whether
that is `about_stock`, as far as its words tell. With "waits" in it, a pod of ours is there that the
helper has not rented. It waits for the `release` then, too, and forgets that pod only once RunPod
confirms it.

It ends once nothing is rented any more. That something may be rented is in gpunit's own files in
the music folder, for the helpers after this one. Itself it also goes by what it knows, for the
folder can be gone with its disk: a GPU that it has known of is released only once RunPod has
confirmed it, and for that no file is needed. gpunit's lines and all errors go to stderr, a log
file.
"""

import json
import math
import os
import re
import signal
import socket
import subprocess
import sys
import threading
import time
import traceback
from collections.abc import Sequence
from contextlib import suppress
from dataclasses import dataclass, field, replace
from io import RawIOBase
from pathlib import Path
from queue import Empty, SimpleQueue
from typing import Any

import gpunit
from gpunit import library, lifecycle, log, runpod
from gpunit.library import SIGNALS
from gpunit.spec import Port, Spec
from gpunit.state import State

from syntone.clock import ALWAYS
from syntone.gpu.runpod import money, remote
from syntone.gpu.runpod.provider import SHOWN, RunPod
from syntone.gpu.runpod.turn import Files, NoTurn, Turn, may_be_rented

GPU_LOG = 200  # the last lines of the GPU's own log that are looked at, and kept
# What boot.py says, after the time: at the end of the program, and before.
ENDED = re.compile(r"\S+ (the command (exited|could not start)\b.*)")
STEP = re.compile(r"\S+ step: ")
TIME = re.compile(r"^\S+Z (?=\S)")  # what gpunit begins each line with
NO_CAPACITY, NO_FIT = 4, 5  # gpunit's exit codes for: no GPU is free, none is cheap enough
SOON = 1  # seconds. A server that looks whether a helper is at work takes the turn for a moment
LONGEST = 5 * 60  # seconds from one try to release to the next
STOPPED = "somebody has ended the program that holds it"
ANOTHER = (
    "a GPU is still rented that this music folder does not know. Syntone gives it back now; if "
    "Make shows Release again, press that. Then start again"
)


def main() -> None:
    for number in SIGNALS:
        signal.signal(number, lambda *_: sys.exit())  # nothing is rented yet
    pipe, events = _own_pipes()
    said = pipe.readline()
    if not said.endswith(b"\n"):
        return  # the server was gone before it had said all of it
    with log.redirect(_log):  # gpunit's own way ends with an error when the disk is full
        try:
            _do(json.loads(said), pipe, events)
        except Exception as wrong:
            events.tell(released=False, why=_why(wrong))
            raise


def _do(task: dict[str, Any], pipe: RawIOBase, events: "_Events") -> None:
    runpod.API = task["api"]
    folder = Path(task["folder"])
    _log(f"{log.utc()} the helper is process {os.getpid()}")
    awake = _keep_awake() if task["keep_awake"] else None
    try:
        turn = Turn(folder)
    except OSError as wrong:
        _log_error(wrong)
        if "rent" in task:  # so none is asked for
            why = f"the file .gpunit/turn in the music folder cannot be used: {wrong.strerror}"
            events.tell(ended="CannotRent", why=why)
            events.tell(released=True)
            return
        turn = NoTurn()
    state = Files(folder)
    provider = RunPod(task["key"], state, turn, lambda gpu: events.tell(gpu=gpu), task["settling"])

    rental = task.get("rent")
    provider.created = not rental  # by an earlier helper: then no signal ends this one

    def end(*_: object) -> None:
        if not (provider.created or provider.found_another):
            events.tell(released=True)
            sys.exit()

    for number in SIGNALS:  # gpunit has handlers of its own, as long as it holds a GPU
        signal.signal(number, end)
    spec = Spec(
        "syntone",
        task["image"],
        gpus=(),
        vram_gb=20,
        ceiling_s=0,
        disk_gb=money.DISK,
        cuda="12.8",  # the one that the image's PyTorch is built for
    )
    if not rental:
        known, lost = task.get("known", False), task.get("lost", 0)
        work = _Work(spec, provider, state, events, turn, awake, known=known, lost=lost)
        work.release(_Server(pipe, provider), task["pause"])
        return
    if not turn.take(SOON) or may_be_rented(folder):
        events.tell(ended="NotReleased")
        return
    spec = replace(spec, **rental, ports=(Port(remote=remote.PORT, local=_free_port()),))
    work = _Work(spec, provider, state, events, turn, awake, free=task["free"])
    server = _Server(pipe, provider)
    _give_up(task["answer_by"], provider, state, events)
    work.rent(task["look_every"])
    if provider.found_another:  # gpunit leaves it alone
        work.release(server, task["pause"])
    elif work.known or may_be_rented(folder):  # gpunit has tried to release it
        if server.has_asked():
            events.tell(released=False, **_why_not(provider))
        work.release(server, task["pause"], tried=True)
    else:
        events.tell(released=True)


class _Events:
    def __init__(self, pipe: int) -> None:
        self._pipe = pipe

    def tell(self, **event: object) -> None:
        with suppress(OSError):  # nobody listens any more, and the GPU is still to be released
            os.write(self._pipe, json.dumps(event).encode() + b"\n")


class _Server:
    """What the server wants. Both, that it wants the release and that it is gone, end the rental at
    once: a signal does it, as gpunit has its session on the main thread."""

    def __init__(self, pipe: RawIOBase, provider: RunPod) -> None:
        self._asked: SimpleQueue[bool] = SimpleQueue()  # the last is False: it is gone
        main = threading.get_ident()

        def listen() -> None:
            try:
                for line in pipe:
                    if line == b"log\n":
                        _keep_log(provider)
                    else:
                        provider.refused = None  # what RunPod answers from now on is to the release
                        self._asked.put(True)
                        signal.pthread_kill(main, signal.SIGTERM)
            finally:  # whatever ends it, nobody is heard any more
                self._asked.put(False)
                signal.pthread_kill(main, signal.SIGTERM)

        threading.Thread(target=listen, daemon=True).start()

    def asks(self) -> bool:
        """Wait until it asks for the release: False when it is gone and never will."""
        asked = self._asked.get()
        if not asked:
            self._asked.put(False)  # for the next time
        return asked

    def has_asked(self) -> bool:
        """Whether it did since the last time. It does not wait."""
        asked = False
        with suppress(Empty):
            while self._asked.get_nowait():
                asked = True
            self._asked.put(False)
        return asked


class _ProgramEnded(Exception):
    """What the GPU was rented for does not run any more. The text is the last that it said."""


@dataclass
class _Work:
    spec: Spec
    provider: RunPod
    state: State
    events: _Events
    turn: Turn
    awake: subprocess.Popen[bytes] | None  # what keeps this computer awake
    known: bool = False  # a GPU may be rented, also when the files say so no more
    # For so many seconds a GPU may run of which the files here say nothing. 0: there is none.
    lost: float = 0
    said: set[str] = field(default_factory=set)  # the lines in the log about a release
    free: Sequence[str] = ()  # the GPUs that the prices called free before one was asked for

    def rent(self, look_every: float) -> None:
        """Rent a GPU and hold it until the server wants the release. gpunit then releases it."""
        provider, tell = self.provider, self.events.tell
        try:
            with library.open_session(self.spec, provider, self.state, _log) as session:
                tell(port=session.port(remote.PORT))
                while True:  # until a signal comes, or gpunit loses the tunnel
                    time.sleep(look_every)
                    _look(provider)
        except gpunit.Interrupted:
            tell(ended="GpuFailed", why=STOPPED)
        except gpunit.TeardownFailed as failed:
            self.known = True
            cause = failed.__cause__ or failed
            stopped = isinstance(cause, gpunit.Interrupted)
            tell(ended="GpuFailed", why=STOPPED if stopped else str(cause))
        except Exception as wrong:  # gpunit refused or lost an answer, or the disk is full
            _log_error(wrong)
            # These come once gpunit has released the GPU. Any other can come out of that release.
            released = isinstance(wrong, (gpunit.Refused, gpunit.Lost, _ProgramEnded))
            self.known = provider.may_be_rented and not released
            if provider.found_another:  # so gpunit has asked for none
                tell(ended="NotReleased", why=ANOTHER, waits=True)
                return
            no_stock = isinstance(wrong, gpunit.Refused) and wrong.code in (NO_CAPACITY, NO_FIT)
            if no_stock and provider.too_late:
                tell(ended="GpuFailed", why="RunPod was too slow to say that none is free")
                return
            if no_stock and (refusal := provider.refusal(self.free)):  # all are stock to gpunit
                if refusal.stays:
                    tell(ended="CannotRent", why=refusal.why)
                else:
                    about_stock, said = refusal.about_stock, refusal.why
                    tell(ended="NoStock", why=str(wrong), said=said, about_stock=about_stock)
                return
            none = "NoStock" if no_stock else "CannotRent"
            tell(ended="GpuFailed" if provider.may_be_rented else none, why=str(wrong))

    def release(self, server: _Server, pause: float, *, tried: bool = False) -> None:
        """Release what may still be rented: each time that the server asks for it, and once that
        is gone, again and again until RunPod confirms it or the GPU has stopped itself for sure.
        Between two tries another helper can have the turn, one of a new server.

        The server can ask for days. Once the GPU should have stopped itself, this computer may fall
        asleep between two tries."""
        wait = pause if tried else 0
        lost_stops = time.clock_gettime(ALWAYS) + self.lost  # on the clock that nobody sets
        is_lost = False  # the folder had nothing of it: its stop time there is of an older one
        while True:
            with suppress(OSError):  # its disk is gone
                self.turn.give()
            alone = not server.asks()
            if alone:
                time.sleep(wait)
                wait = min(max(pause, 2 * wait), LONGEST)
            with suppress(OSError):  # its disk is gone, and with it what another one could hold
                if not self.turn.take(0 if alone else math.inf):
                    return  # the other one stays at it
            in_files = may_be_rented(self.state.dir.parent)
            self.known = self.known or in_files or self.provider.found_another
            if not (self.known or self.lost):
                self.events.tell(released=True)
                return
            if not (self.known or is_lost):
                is_lost = True
                with suppress(OSError):  # the disk is full: then only this helper knows
                    self.turn.stops_in(self.lost)
                    self.provider.remember()  # so the next helper goes by that time, and no new one
            left = lost_stops - time.clock_gettime(ALWAYS) if is_lost else self.turn.left
            if left < 0 and self.awake:
                self.awake.terminate()
                self.awake.wait()
                self.awake = None
            last = alone and left < 0
            why_not = self._release()
            if why_not is None:
                self.events.tell(released=True)
                return
            if last:
                _log(f"{log.utc()} the GPU has stopped itself by now; the next release looks again")
                return
            self.events.tell(released=False, **why_not)

    def _release(self) -> dict[str, str] | None:
        """Try it once. None when RunPod has confirmed it, else why it has not, if that is known."""
        self.provider.refused = None
        with log.redirect(self._say_once):
            try:
                self.provider.settle(self.spec)
                if lifecycle.down(self.spec, self.provider, self.state) == 0:
                    return None
            except Exception as wrong:
                self._say_once(_traceback(wrong))
                return {"why": _why(wrong)}
        return _why_not(self.provider)

    def _say_once(self, line: str) -> None:
        """For the log: the tries can go on for days, and mostly go as the one before."""
        what = TIME.sub("", line)
        if what not in self.said:
            self.said.add(what)
            _log(line)


def _why(wrong: Exception) -> str:
    return (getattr(wrong, "strerror", None) or str(wrong) or type(wrong).__name__)[:SHOWN]


def _why_not(provider: RunPod) -> dict[str, str]:
    """For the event that a release is not confirmed: what RunPod answered last that was not good,
    as the page can say it. Nothing when every answer was good in itself."""
    match provider.refused:
        case None:
            return {}
        case 0:
            return {"why": "RunPod gave no answer"}
        case 401 | 403:
            return {"why": "RunPod does not accept the key"}
        case status:
            return {"why": f"RunPod answered {status}"}


def _look(provider: RunPod) -> None:
    """Ends with _ProgramEnded when boot.py says so in the GPU's log. It stops the GPU a minute
    later, and then the log is gone."""
    lines = provider.log(provider.rented, tail=GPU_LOG)
    for number, line in enumerate(lines):
        if ended := ENDED.match(line):
            _keep(lines)
            how, before = log.clean(ended[1]), lines[number - 1] if number else ""
            if before and not STEP.match(before):
                how = f"{log.clean(before).strip()[:300]} ({how})"
            raise _ProgramEnded(f"the program on it has ended: {how[:400]}")


def _keep_log(provider: RunPod) -> None:
    try:
        _keep(provider.log(provider.rented, tail=GPU_LOG))
    except Exception as wrong:  # the release that comes next is to be heard
        _log_error(wrong)


def _keep(lines: list[str]) -> None:
    for line in lines:
        _log(f"on the GPU: {log.clean(line)}")


def _give_up(at: float, provider: RunPod, state: State, events: _Events) -> None:
    """At this moment, end when no GPU was asked for yet, however long RunPod or gpunit still take.
    The clock counts for all processes of the machine."""

    def give_up() -> None:
        with provider.creating:
            provider.too_late = True
            if provider.created or provider.found_another:
                return
            events.tell(ended="CannotRent", why="RunPod takes too long to answer")
            if state.began:  # gpunit has marked it a moment ago, but nothing was asked for
                state.clear_pending()
            events.tell(released=True)
            os._exit(0)

    timer = threading.Timer(max(0, at - time.monotonic()), give_up)
    timer.daemon = True
    timer.start()


def _keep_awake() -> subprocess.Popen[bytes] | None:
    """A Mac does not fall asleep by itself as long as this process runs. It still does when its lid
    is closed. `caffeinate` sees the end of this process by itself, whatever that is."""
    try:
        return subprocess.Popen(["caffeinate", "-i", "-w", str(os.getpid())])
    except OSError as wrong:
        _log(f"{log.utc()} this computer may fall asleep: {wrong}")
        return None


def _own_pipes() -> tuple[RawIOBase, _Events]:
    """The two pipes to the server, kept from the programs that gpunit starts: they get nothing to
    read, and what they print goes to the log."""
    server, events = os.dup(0), os.dup(1)
    nothing = os.open(os.devnull, os.O_RDONLY)
    os.dup2(nothing, 0)
    os.dup2(2, 1)
    return os.fdopen(server, "rb", buffering=0), _Events(events)


def _free_port() -> int:
    """The tunnel takes it only once the GPU is up. Until then it is free, so it is none of those
    that a system gives to any program, from 32768 on. Two helpers at once begin at two places."""
    for port in range(20000 + os.getpid() % 10000, 32768):
        with suppress(OSError), socket.socket() as probe:
            probe.bind(("127.0.0.1", port))
            return port
    raise OSError("no port of this computer is free")


def _log_error(wrong: Exception) -> None:
    _log(_traceback(wrong))


def _traceback(wrong: Exception) -> str:
    return "".join(traceback.format_exception(wrong)).rstrip()


def _log(line: str) -> None:
    with suppress(OSError):
        print(line, file=sys.stderr, flush=True)


if __name__ == "__main__":
    main()
