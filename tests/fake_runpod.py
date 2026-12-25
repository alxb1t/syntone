"""A RunPod on this machine that costs nothing: the calls of its REST v2 that Syntone makes."""

import json
from collections.abc import Callable
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from types import TracebackType
from typing import Any, Self
from urllib.parse import parse_qs, unquote, urlsplit

KEY = "rpa_THE0KEY0OF0THE0TESTS"

Answer = tuple[int, dict[str, Any] | None]


@dataclass
class Card:
    """A kind of GPU in RunPod's catalogue."""

    price: float
    memory: int
    in_stock: bool = True


class FakeRunPod:
    """What a test changes on it holds from the next call on."""

    def __init__(self) -> None:
        self.cards = {
            "NVIDIA RTX A4500": Card(0.25, 20),
            "NVIDIA RTX A5000": Card(0.27, 24),
            "NVIDIA RTX 4000 Ada Generation": Card(0.28, 20),
            "NVIDIA GeForce RTX 4090": Card(0.89, 24),
        }
        self._server = ThreadingHTTPServer(("127.0.0.1", 0), _handler(self._answer))
        self._server.daemon_threads = True
        self.url = f"http://127.0.0.1:{self._server.server_port}/v2"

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

    def _answer(self, method: str, url: str, key: str, body: dict[str, Any]) -> Answer:
        if key != KEY:
            return _problem(401, "Unauthorized", "The API key is not valid")
        parts = urlsplit(url)
        match (method, *map(unquote, parts.path.split("/")[2:])):
            case "GET", "catalog", "gpus", name if name in self.cards:
                return 200, self._card(name, stock="include" in parse_qs(parts.query))
        return _problem(404, "Not Found", f"{method} {url}")

    def _card(self, name: str, *, stock: bool) -> dict[str, Any]:
        card = self.cards[name]
        entry = {"id": name, "memory": card.memory, "price": {"secure": card.price}}
        if not stock:
            return entry
        if not card.in_stock:  # RunPod then leaves out the data centres
            return entry | {"availability": "NONE"}
        centres = [
            {"id": "US-KS-2", "availability": "NONE"},
            {"id": "EU-RO-1", "availability": "LOW"},
        ]
        return entry | {"availability": "LOW", "dataCenters": centres}


def _problem(status: int, title: str, detail: str) -> Answer:
    return status, {"title": title, "status": status, "detail": detail}


def _handler(
    answer: Callable[[str, str, str, dict[str, Any]], Answer],
) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        def _any(self) -> None:
            sent = self.rfile.read(int(self.headers.get("Content-Length", 0)))
            key = self.headers.get("Authorization", "").removeprefix("Bearer ")
            status, body = answer(self.command, self.path, key, json.loads(sent or "{}"))
            content = b"" if body is None else json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)

        do_GET = do_POST = do_DELETE = _any

        def log_message(self, format: str, *args: object) -> None:
            pass

    return Handler
