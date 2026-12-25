"""The runner on the GPU, `image/runner.py`, as it is reached through the tunnel."""

import json
from collections.abc import Iterator
from dataclasses import asdict
from hashlib import sha256
from http.client import HTTPConnection, HTTPException, HTTPResponse
from typing import Any
from urllib.parse import quote

from syntone.gpu import GpuFailed, Order

PORT = 8000  # where it listens on the GPU
PATIENCE = 20.0  # seconds without a sign of life after which a question is given up


class Unreachable(Exception):
    """No answer, or half of one: the tunnel or the GPU is gone, for a moment or for good."""


class Remote:
    """`port` is the tunnel's end on this machine."""

    def __init__(self, port: int) -> None:
        self._port = port

    def model(self) -> dict[str, Any]:
        return self._asked("GET", "/")

    def track(self, order: Order) -> dict[str, Any]:
        """How the track of this order is. It is made from the first time on that this is asked."""
        return self._asked("PUT", _path(order.id), json.dumps(asdict(order)))

    def audio(self, id: str) -> Iterator[bytes]:
        """The track that was made. Ends with GpuFailed when there is none, or when what came is not
        what is on the GPU; so nothing is to be kept before all of it has come."""
        connection = HTTPConnection("127.0.0.1", self._port, timeout=PATIENCE)
        try:
            answer = _answer(connection, "GET", f"{_path(id)}/audio")
            if answer.status != 200:
                raise GpuFailed(f"The track {id} was not made on this GPU.")
            came = sha256()
            while data := _read(answer, 1 << 16):
                came.update(data)
                yield data
            if came.hexdigest() != answer.headers["Sha256"]:
                raise GpuFailed(f"The track {id} was damaged on its way from the GPU.")
        finally:
            connection.close()

    def _asked(self, method: str, path: str, body: str | None = None) -> dict[str, Any]:
        connection = HTTPConnection("127.0.0.1", self._port, timeout=PATIENCE)
        try:
            return json.loads(_read(_answer(connection, method, path, body)))
        except ValueError as wrong:
            raise Unreachable from wrong
        finally:
            connection.close()


def _path(id: str) -> str:
    return f"/tracks/{quote(id, safe='')}"


def _answer(
    connection: HTTPConnection, method: str, path: str, body: str | None = None
) -> HTTPResponse:
    try:
        connection.request(method, path, body)
        return connection.getresponse()
    except (OSError, HTTPException) as wrong:
        raise Unreachable from wrong


def _read(answer: HTTPResponse, size: int | None = None) -> bytes:
    try:
        return answer.read(size)
    except (OSError, HTTPException) as wrong:
        raise Unreachable from wrong
