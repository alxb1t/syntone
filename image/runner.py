"""What runs on the rented GPU: it loads the model once, then makes one track after the other.

It needs nothing but Python itself. Syntone reaches it through gpunit's tunnel, for it listens only
on the GPU's own loopback:

    GET /                    how the model is: {"state": "loading" | "ready" | "broken"}
    PUT /tracks/<id>         make this track, the order as JSON, unless it was ordered before; and
                             how it is: {"state": "making" | "made" | "failed"}
    GET /tracks/<id>/audio   the FLAC that was made, its checksum in the header `Sha256`

What is broken or failed has a "why", in words. Every answer comes at once, so a tunnel that breaks
loses nothing: the question is asked again.
"""

import hashlib
import json
import shutil
import sys
import traceback
from collections.abc import Callable
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from queue import SimpleQueue
from threading import Lock, Thread
from typing import Any
from urllib.parse import unquote

PORT = 8000

Order = dict[str, Any]  # prompt, tempo (beats a minute), length (seconds) and seed
Make = Callable[[Order, Path], None]  # writes the track: FLAC, 48 kHz, 24 bit, stereo


@dataclass
class _Track:
    order: Order
    file: Path
    state: str = "making"
    why: str = ""
    sha256: str = ""


class _Runner:
    def __init__(self, folder: Path) -> None:
        self.state = "loading"
        self.why = ""
        self._folder = folder
        self._tracks: dict[str, _Track] = {}
        self._ordered: SimpleQueue[_Track] = SimpleQueue()
        self._lock = Lock()

    def order(self, id: str, order: Order) -> _Track:
        with self._lock:
            if id not in self._tracks:
                file = self._folder / f"{len(self._tracks) + 1}.flac"  # no id can be a path
                self._tracks[id] = _Track(order, file)
                self._ordered.put(self._tracks[id])
            return self._tracks[id]

    def made(self, id: str) -> _Track | None:
        track = self._tracks.get(id)
        return track if track and track.state == "made" else None

    def run(self, load: Callable[[], Make]) -> None:
        """On the main thread, as a model may want it. It never returns: when the model is broken,
        there is still the reason to be asked for."""
        try:
            make = load()
        except Exception as wrong:
            self.why, self.state = _said(wrong), "broken"
        else:
            self.state = "ready"
        while True:
            track = self._ordered.get()
            if self.state == "broken":
                track.why, track.state = self.why, "failed"
                continue
            try:
                make(track.order, track.file)
                with track.file.open("rb") as audio:
                    track.sha256 = hashlib.file_digest(audio, "sha256").hexdigest()
                track.state = "made"
            except Exception as wrong:
                track.why, track.state = _said(wrong), "failed"


def _said(wrong: Exception) -> str:
    """The error in a line; all of it is in the log."""
    traceback.print_exception(wrong, file=sys.stderr)
    return next(iter(str(wrong).splitlines()), "")[:300] or type(wrong).__name__


def serve(load: Callable[[], Make], folder: Path, port: int = PORT) -> None:
    """Answer at once, load, and make what is ordered, in `folder`. Port 0 is any free one."""
    runner = _Runner(folder)
    server = ThreadingHTTPServer(("127.0.0.1", port), _handler(runner))
    Thread(target=server.serve_forever, daemon=True).start()
    print(f"the runner is on port {server.server_port}", flush=True)
    runner.run(load)


def _handler(runner: _Runner) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            match self.path.split("/")[1:]:
                case [""]:
                    self._say(200, runner.state, runner.why)
                case ["tracks", id, "audio"] if track := runner.made(unquote(id)):
                    with track.file.open("rb") as audio:
                        self.send_response(200)
                        self.send_header("Content-Length", str(track.file.stat().st_size))
                        self.send_header("Sha256", track.sha256)
                        self.end_headers()
                        shutil.copyfileobj(audio, self.wfile)
                case _:
                    self._say(404, "unknown")

        def do_PUT(self) -> None:
            order = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            match self.path.split("/")[1:]:
                case ["tracks", id]:
                    track = runner.order(unquote(id), order)
                    self._say(200, track.state, track.why)
                case _:
                    self._say(404, "unknown")

        def _say(self, status: int, state: str, why: str = "") -> None:
            content = json.dumps({"state": state} | ({"why": why} if why else {})).encode()
            self.send_response(status)
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)

        def log_message(self, format: str, *args: object) -> None:
            pass  # a question comes several times a second

    return Handler
