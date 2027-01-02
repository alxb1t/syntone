"""The server as a process: it runs until it is quit, and does not leave a GPU rented."""

import asyncio
import os
import signal
import socket
import sys
from contextlib import suppress

import uvicorn
from fastapi import FastAPI

from syntone.runner import Runner
from syntone.server.door import link


def serve(app: FastAPI, runner: Runner, port: int) -> None:
    """Serve the app on this machine only, until Ctrl-C or a signal. Then the GPU is released, which
    can take a few minutes when the provider does not answer; a second Ctrl-C does not wait."""
    # A page that is open asks every 2 seconds, and is not to hold it up.
    config = uvicorn.Config(
        app,
        host="127.0.0.1",
        port=port,
        access_log=False,
        lifespan="off",  # the app has none, and a second Ctrl-C would leave it with a traceback
        timeout_graceful_shutdown=2,
    )
    server = _Server(config, app, runner)
    # uvicorn knows Ctrl-C and `kill`. This one comes when the terminal's window is closed.
    if signal.getsignal(signal.SIGHUP) == signal.SIG_DFL:
        signal.signal(signal.SIGHUP, server.handle_exit)
    with suppress(KeyboardInterrupt):  # which uvicorn raises again at its end
        server.run()
    # A track may still be being measured, which the next start does anew. Python's own end would
    # take the ground from under that, and the process would crash.
    with suppress(OSError):
        sys.stdout.flush()
        sys.stderr.flush()
    os._exit(0)


class _Server(uvicorn.Server):
    def __init__(self, config: uvicorn.Config, app: FastAPI, runner: Runner) -> None:
        super().__init__(config)
        self._app = app
        self._runner = runner

    async def startup(self, sockets: list[socket.socket] | None = None) -> None:
        await super().startup(sockets)
        # Not before: when the port is taken, another Syntone may run, and the GPU be its own.
        self._runner.recover()
        # The port may be one that the system has chosen.
        host, port = self.servers[0].sockets[0].getsockname()[:2]
        _say(f"Open Syntone: {link(self._app, f'http://{host}:{port}')}")

    async def shutdown(self, sockets: list[socket.socket] | None = None) -> None:
        await asyncio.to_thread(self._runner.quit)
        if not self._runner.given_back(0):
            _say("Releasing the GPU. Ctrl-C again quits without waiting for that.")
        while not self._runner.given_back(0) and not self.force_exit:
            await asyncio.sleep(0.05)
        if self._runner.unconfirmed or not self._runner.given_back(0):
            _say(
                "The release of the GPU was not confirmed. It may still cost money. "
                "Start Syntone again: it asks for the release first."
            )
        await super().shutdown(sockets)
        # Nobody asks any more. The process ends without an end of its own: see `serve`.
        await asyncio.to_thread(self._app.state.library_news.close)


def _say(words: str) -> None:
    with suppress(OSError):  # the terminal may be gone
        print(words, flush=True)
