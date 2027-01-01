"""The runner on the GPU, `image/runner.py`, as it is reached through the tunnel."""

import json
from collections.abc import Generator, Iterator
from contextlib import contextmanager
from dataclasses import asdict
from hashlib import sha256
from http.client import HTTPConnection, HTTPException, HTTPResponse
from typing import Any
from urllib.parse import quote

from syntone.gpu import GpuFailed, Order

PORT = 8000  # where it listens on the GPU
# The runner answers only who has the secret of this rental. It gets it in this variable of its
# environment, and is sent it with each question.
SECRET, HEADER = "SYNTONE_SECRET", "Syntone-Secret"
REFUSED = (
    "The GPU refuses what Syntone asks of it: the secret of this rental is not the one that it has."
)
PATIENCE = 20.0  # seconds without a sign of life after which a question is given up


class Unreachable(Exception):
    """No answer, or half of one: the tunnel or the GPU is gone, for a moment or for good."""


class Remote:
    """`port` is the tunnel's end on this machine. Each question ends with GpuFailed when the runner
    does not take the secret, for it never will. One from before there was a secret ignores it."""

    def __init__(self, port: int, secret: str) -> None:
        self._port = port
        self._secret = secret

    def model(self) -> dict[str, Any]:
        return self._state("GET", "/")

    def track(self, order: Order) -> dict[str, Any]:
        """How the track of this order is. It is made from the first time on that this is asked."""
        return self._state("PUT", _path(order.id), json.dumps(asdict(order)))

    def audio(self, id: str) -> Iterator[bytes]:
        """The track that was made. Ends with GpuFailed when there is none, or when what came is not
        what is on the GPU; so nothing is to be kept before all of it has come."""
        with self._answer("GET", f"{_path(id)}/audio") as answer:
            if answer.status != 200:
                raise GpuFailed(f"The track {id} was not made on this GPU.")
            came = sha256()
            while data := answer.read(1 << 16):
                came.update(data)
                yield data
            if answer.length:  # so many bytes are missing: `read` does not mind
                raise Unreachable
            if came.hexdigest() != answer.headers["Sha256"]:
                raise GpuFailed(f"The track {id} was damaged on its way from the GPU.")

    def _state(self, method: str, path: str, body: str | None = None) -> dict[str, Any]:
        with self._answer(method, path, body) as answer:
            return json.load(answer)

    @contextmanager
    def _answer(self, method: str, path: str, body: str | None = None) -> Generator[HTTPResponse]:
        """What breaks while it is asked for or read is Unreachable."""
        connection = HTTPConnection("127.0.0.1", self._port, timeout=PATIENCE)
        try:
            connection.request(method, path, body, {HEADER: self._secret})
            answer = connection.getresponse()
            if answer.status == 403:
                raise GpuFailed(REFUSED)
            yield answer
        except (OSError, HTTPException, ValueError) as wrong:  # ValueError: half of the JSON
            raise Unreachable from wrong
        finally:
            connection.close()


def _path(id: str) -> str:
    return f"/tracks/{quote(id, safe='')}"
