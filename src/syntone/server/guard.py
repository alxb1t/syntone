"""Keeps other sites that are open in the browser, and other programs, away from the server."""

from fastapi import FastAPI
from starlette.datastructures import MutableHeaders
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.requests import HTTPConnection
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from syntone.server.door import Door

READS = ("GET", "HEAD", "OPTIONS")

FOREIGN = "Only Syntone's own page can ask this."
NO_KEY = (
    "This browser does not have Syntone's key, or not any more. Open Syntone by the link in the "
    "terminal where it was started."
)


def _is_api(path: str) -> bool:
    return f"{path}/".startswith("/api/")


def guard(app: FastAPI, door: Door) -> None:
    """Refuse a host name that is not this machine's, what another site asks of the API, a write
    from another origin or without the key, and to be shown in the frame of another page.

    Another site gets to read no answer. But the server would do what it takes to give one, and the
    prices take the provider's.

    A name that a stranger has pointed at 127.0.0.1 would make their page and this server one site.
    A click in a frame that they hide would have the app's own origin.
    """
    app.add_middleware(OwnPageOnly, door=door)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])
    app.add_middleware(NoFrames)


class OwnPageOnly:
    """Holds the API to the app's own page, and every write to who has the key."""

    def __init__(self, app: ASGIApp, door: Door) -> None:
        self.app = app
        self._door = door

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and (why := self._why_not(scope)):
            # Under the name by which the page shows what the routes refuse.
            refusal = JSONResponse({"detail": why}, status_code=403)
            return await refusal(scope, receive, send)
        await self.app(scope, receive, send)

    def _why_not(self, scope: Scope) -> str | None:
        connection = HTTPConnection(scope)
        headers = connection.headers
        # For whom a browser asks; one that is older, or a program that is no browser, does not say.
        asks_for = headers.get("sec-fetch-site", "none")
        if _is_api(scope["path"]) and asks_for not in ("same-origin", "none"):
            return FOREIGN
        if scope["method"] in READS:
            return None
        # A browser names the origin of every write; a program that is no browser names none.
        origin = headers.get("origin")
        if origin is not None and origin != f"http://{headers.get('host')}":
            return FOREIGN
        return None if self._door.knows(connection.cookies) else NO_KEY


class NoFrames:
    """Tells the browser, with every answer, to show it in no frame."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        async def send_marked(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers["Content-Security-Policy"] = "frame-ancestors 'none'"
            await send(message)

        await self.app(scope, receive, send_marked)
