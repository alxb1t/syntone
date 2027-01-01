"""A RunPod on this machine that costs nothing: the calls of its REST v2 that are made here.

A pod is a process here: the image's own runner, with the synthesiser in the place of the model. The
tools of OpenSSH that gpunit calls are stand-ins, in the folder `tools`: they check no key, and the
tunnel of `ssh` goes straight to the runner. A Mac's `caffeinate` is there, too.
"""

import json
import os
import shlex
import subprocess
import sys
import time
from collections.abc import Callable, Generator
from contextlib import contextmanager
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Event, Lock, Thread
from types import TracebackType
from typing import Any, Self
from urllib.parse import parse_qs, unquote, urlsplit

import runner
from fake_ssh import FINGERPRINT

KEY = "rpa_THE0KEY0OF0THE0TESTS"
NO_STOCK = (
    "There are no instances currently available"  # what a pod that finds no GPU is refused with
)
TESTS = Path(__file__).parent

Answer = tuple[int, dict[str, Any] | str | None] | None  # none: the connection ends without one


@dataclass
class Card:
    """A kind of GPU in RunPod's catalogue."""

    price: float
    memory: int
    in_stock: bool = True
    priced: bool = True  # else it is in the catalogue without a price in the secure cloud
    said: dict[str, Any] | str = ""  # what the catalogue answers instead


@dataclass
class Pod:
    """A rented GPU. `asked` is the body of the call that created it, `folder` its disk."""

    id: str
    asked: dict[str, Any]
    folder: Path
    process: subprocess.Popen[str]
    port: int  # where its runner is; also given as the port of its SSH

    def shown(self) -> dict[str, Any]:
        address = {"host": "127.0.0.1", "port": self.port}
        known = {name: self.asked[name] for name in ("name", "image")}
        return known | {"id": self.id, "status": "RUNNING", "ssh": {"direct": address}}

    @property
    def secret(self) -> str:
        """Of this rental, as RunPod was given it."""
        return self.asked["env"][runner.SECRET]

    def log(self) -> str:
        env = self.asked["env"]
        lines = (
            f"2026-03-01T09:00:00Z step: the ceiling, {env['GPUNIT_CEILING']}s",
            f"gpunit host key {env['GPUNIT_NONCE']}: {FINGERPRINT}",
            "2026-03-01T09:00:01Z step: the command",
            *(self.folder / "log").read_text().splitlines(),
        )
        if (code := self.process.poll()) is not None:  # boot.py stops the pod a minute later
            code = 128 - code if code < 0 else code  # after a signal, as a shell counts
            lines += (f"2026-03-01T09:00:02Z the command exited {code}",)
        return "".join(f"data: {json.dumps({'line': line})}\n" for line in lines)


@dataclass
class Faults:
    """What goes wrong from now on."""

    unconfirmed_releases: int = 0  # so many times deleting a pod fails
    unread_lists: int = 0  # so many times the pods are not listed
    model_breaks: str = ""  # why the model of the next pod does not load
    never_loads: bool = False  # the model of the next pod loads for ever
    program_ends: str = ""  # the last words of the next pod's program, which ends at its start
    program_late: float = 0  # seconds until the program of the next pod answers
    secret: str | None = None  # what the next pod has as its secret, in place of what was asked for
    asks_for_no_secret: bool = False  # the next pod has the image from before there was one
    slow: float = 0  # seconds from the call that creates a pod to its answer
    unanswered: bool = False  # the call that creates a pod gets no answer, and yet makes one
    refuses: str = ""  # the call that creates a pod is refused with these words, whatever is free
    unreachable: bool = False  # no pod has an address
    slow_reads: float = 0  # seconds that the answer to every other question takes
    clock_behind: float = 0  # seconds that its clock is behind the one of this computer
    cut: str = ""  # an answer to a call that has this in it ends in the middle of a chunk


class Server(ThreadingHTTPServer):
    request_queue_size = 128  # with Python's 5, the prices of six GPUs at once are refused on a Mac


class FakeRunPod:
    """What a test changes on it holds from the next call on. `pods` are those rented now, and
    `created` all there ever were. `folder` is a new one, for itself."""

    def __init__(self, folder: Path) -> None:
        folder.mkdir()
        self._folder = folder
        self.tools = _tools(folder / "tools")
        self.faults = Faults()
        self.pods: dict[str, Pod] = {}
        self.created: list[Pod] = []
        self.heard: list[str] = []  # each call: its method, its address and what was sent with it
        self.creating = Event()  # the first pod was asked for
        self.listing = Event()  # the pods were asked for
        self.listed = Event()  # and it was looked which there are
        self.waited_for = Event()  # somebody looks whether a pod can be reached
        self.deleting = Event()  # a pod is to be deleted
        self.deletes = 0  # how often that was asked for
        self.at_a_list: Callable[[], object] = lambda: None  # called before one goes on
        self.at_a_create: Callable[[], object] = lambda: None
        self.at_a_delete: Callable[[], object] = lambda: None
        self._lock = Lock()
        self.cards = {
            "NVIDIA RTX A4500": Card(0.25, 20),
            "NVIDIA RTX A5000": Card(0.27, 24),
            "NVIDIA RTX 4000 Ada Generation": Card(0.28, 20),
            "NVIDIA L4": Card(0.69, 24),
            "NVIDIA RTX PRO 4500 Blackwell": Card(0.79, 32),
            "NVIDIA GeForce RTX 4090": Card(0.89, 24),
        }
        self._server = Server(("127.0.0.1", 0), _handler(self._answer, self._cuts, self._time))
        self._server.daemon_threads = True
        self.url = f"http://127.0.0.1:{self._server.server_port}/v2"

    @property
    def environment(self) -> dict[str, str]:
        """For the programs that ask it: they find its tools before the real ones, and what goes to
        any other machine ends here."""
        nowhere = dict.fromkeys(("HTTPS_PROXY", "https_proxy"), "http://127.0.0.1:9")
        here = dict.fromkeys(("NO_PROXY", "no_proxy"), "127.0.0.1")
        path = f"{self.tools}{os.pathsep}{os.environ['PATH']}"
        home = str(self._folder)  # gpunit writes a ledger there
        return nowhere | here | {"PATH": path, "HOME": home}

    def __enter__(self) -> Self:
        Thread(target=self._server.serve_forever, args=(0.01,), daemon=True).start()
        return self

    def __exit__(
        self,
        kind: type[BaseException] | None,
        error: BaseException | None,
        at: TracebackType | None,
    ) -> None:
        self._server.shutdown()
        self._server.server_close()
        for pod in self.created:
            pod.process.kill()
            pod.process.communicate()

    def _time(self) -> float:
        """What its own clock says."""
        return time.time() - self.faults.clock_behind

    def _cuts(self, call: str) -> bool:
        return bool(self.faults.cut) and self.faults.cut in call

    def _answer(self, method: str, url: str, key: str, body: dict[str, Any]) -> Answer:
        self.heard.append(f"{method} {url} {json.dumps(body)}")
        if key != KEY:
            return _problem(401, "Unauthorized", "The API key is not valid")
        faults, parts = self.faults, urlsplit(url)
        if method == "GET":
            if parts.path.endswith("/pods"):
                self.listing.set()
                self.at_a_list()
            time.sleep(faults.slow_reads)
        match (method, *map(unquote, parts.path.split("/")[2:])):
            case "GET", "catalog", "gpus", name if name in self.cards:
                stock = "include" in parse_qs(parts.query)
                return 200, self.cards[name].said or self._card(name, stock=stock)
            case "GET", "pods" if faults.unread_lists:
                faults.unread_lists -= 1
                return _problem(500, "Internal Server Error", "Try again later")
            case "GET", "pods":
                last = {"nextCursor": None, "hasNextPage": False}
                pods = [pod.shown() for pod in self._now()]
                self.listed.set()
                return 200, {"pods": pods, "pagination": last}
            case "POST", "pods":
                if faults.unanswered:
                    Thread(target=self._create, args=(body,), daemon=True).start()
                    return None
                return self._create(body)
            case "GET", "pods", id if id in self.pods:
                self.waited_for.set()
                return 200, self.pods[id].shown() | ({"ssh": None} if faults.unreachable else {})
            case "GET", "pods", id, "logs" if id in self.pods:
                return 200, self.pods[id].log()
            case "DELETE", "pods", id if id in self.pods:
                return self._delete(id)
            case "GET", "billing", "pods":
                day, cost = f"{time.strftime('%Y-%m-%d', time.gmtime())}T00:00:00Z", 0.05
                billed = [{"podId": pod.id, "startTime": day} for pod in self.created]
                return 200, {"records": [one | {"totalAmount": cost} for one in billed]}
            case "GET", "billing", "network-volumes":
                return 200, {"records": []}
        return _problem(404, "Not Found", f"{method} {url}")

    def _card(self, name: str, *, stock: bool) -> dict[str, Any]:
        card = self.cards[name]
        entry = {
            "id": name,
            "memory": card.memory,
            "price": {"secure": card.price if card.priced else None},
        }
        if not stock:
            return entry
        if not card.in_stock:  # RunPod then leaves out the data centres
            return entry | {"availability": "NONE"}
        centres = [
            {"id": "US-KS-2", "availability": "NONE"},
            {"id": "EU-RO-1", "availability": "LOW"},
        ]
        return entry | {"availability": "LOW", "dataCenters": centres}

    def sell_out(self) -> None:
        """No GPU is free any more."""
        for card in self.cards.values():
            card.in_stock = False

    def stall_the_tunnel(self) -> None:
        """What a pod sends stops on its way, after a little of it."""
        (self.tools / "stall").touch()

    def let_the_tunnel_go_on(self) -> None:
        (self.tools / "stall").unlink(missing_ok=True)

    @contextmanager
    def breaking_tunnel(self) -> Generator[None]:
        """Meanwhile it ends each time that a pod has sent a little of a track."""
        (self.tools / "break").touch()
        yield
        (self.tools / "break").unlink()

    @property
    def stalled(self) -> bool:
        return (self.tools / "stalled").exists()

    @property
    def busy(self) -> bool:
        """Whether the pod that came last has begun the track that `takes a minute`."""
        return "this one takes a minute" in self.created[-1].log()

    @property
    def awake(self) -> str:
        """What keeps this computer awake now: the arguments of the `caffeinate` that runs."""
        try:
            return (self.tools / "awake").read_text()
        except FileNotFoundError:
            return ""

    def leave_behind(self, folder: Path, image: str) -> None:
        """A pod that an earlier process rented and did not release, as gpunit has it in its files
        in the music folder."""
        gpu = {"id": next(iter(self.cards))}
        env = {"GPUNIT_CEILING": "3600", "GPUNIT_NONCE": "", runner.SECRET: "an older one"}
        asked = {"name": "gpunit-syntone", "image": image, "gpu": gpu, "env": env}
        self._create(asked | {"cloud": "SECURE"})
        record = {"id": self.created[-1].id, "image": image, "host": None, "port": None}
        (folder / ".gpunit").mkdir()
        (folder / ".gpunit/pod").write_text(
            json.dumps(record | {"created": "2026-03-01T09:00:00Z"})
        )

    def _now(self) -> list[Pod]:
        with self._lock:
            return list(self.pods.values())

    def _create(self, asked: dict[str, Any]) -> Answer:
        self.creating.set()
        self.at_a_create()
        time.sleep(self.faults.slow)
        card = self.cards.get(asked["gpu"]["id"])
        if self.faults.refuses:
            return _problem(400, "Bad Request", self.faults.refuses)
        if not card or not card.in_stock or asked["cloud"] != "SECURE":
            return _problem(400, "Bad Request", NO_STOCK)
        with self._lock:
            id = f"pod-{len(self.created) + 1}"
            pod = self._boot(id, asked)
            self.pods[id] = pod
            self.created.append(pod)
        return 201, pod.shown() | {"status": "PENDING", "ssh": None}

    def _boot(self, id: str, asked: dict[str, Any]) -> Pod:
        disk = self._folder / id
        disk.mkdir()
        paths = os.pathsep.join([str(TESTS), str(TESTS.parent / "image")])
        faults = self.faults
        loads = "never" if faults.never_loads else ""
        asks = "nothing" if faults.asks_for_no_secret else ""
        does = [faults.model_breaks, faults.program_ends, str(faults.program_late), loads, asks]
        secret = {} if faults.secret is None else {runner.SECRET: faults.secret}
        with (disk / "log").open("w") as log:
            process = subprocess.Popen(
                [sys.executable, TESTS / "synth_runner.py", disk, *does],
                env=os.environ | asked["env"] | secret | {"PYTHONPATH": paths},
                stdout=subprocess.PIPE,
                stderr=log,
                text=True,
            )
        assert process.stdout
        return Pod(id, asked, disk, process, port=int(process.stdout.readline().split()[-1]))

    def _delete(self, id: str) -> Answer:
        self.deleting.set()
        self.at_a_delete()
        with self._lock:
            self.deletes += 1
            if self.faults.unconfirmed_releases:
                self.faults.unconfirmed_releases -= 1
                return _problem(500, "Internal Server Error", "Try again later")
            self.pods.pop(id).process.kill()
        return 204, None


def _tools(folder: Path) -> Path:
    folder.mkdir()
    ssh = ["fake_ssh.py", str(runner.PORT), str(folder)]
    fakes = {name: [*ssh, name] for name in ("ssh", "ssh-keygen", "ssh-keyscan")}
    fakes["caffeinate"] = ["fake_caffeinate.py", str(folder)]
    for name, (fake, *given) in fakes.items():
        script = shlex.join([sys.executable, "-I", str(TESTS / fake), *given])
        (folder / name).write_text(f'#!/bin/sh\nexec {script} "$@"\n')
        (folder / name).chmod(0o755)
    return folder


def _problem(status: int, title: str, detail: str) -> Answer:
    return status, {"title": title, "status": status, "detail": detail}


def _handler(
    answer: Callable[[str, str, str, dict[str, Any]], Answer],
    cuts: Callable[[str], bool],
    now: Callable[[], float],
) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        def date_time_string(self, timestamp: float | None = None) -> str:
            """The `Date` of each answer."""
            return super().date_time_string(now() if timestamp is None else timestamp)

        def _any(self) -> None:
            sent = self.rfile.read(int(self.headers.get("Content-Length", 0)))
            key = self.headers.get("Authorization", "").removeprefix("Bearer ")
            said = answer(self.command, self.path, key, json.loads(sent or "{}"))
            if said is None:
                self.close_connection = True
                return
            status, body = said
            if isinstance(body, dict):
                body = json.dumps(body)
            content = (body or "").encode()
            self.send_response(status)
            if content and cuts(f"{self.command} {self.path}"):
                self.send_header("Transfer-Encoding", "chunked")
                self.end_headers()
                self.wfile.write(b"%x\r\n" % len(content) + content[: len(content) // 2])
                self.close_connection = True
                return
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)

        do_GET = do_POST = do_DELETE = _any

        def log_message(self, format: str, *args: object) -> None:
            pass

    return Handler
