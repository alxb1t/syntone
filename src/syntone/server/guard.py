"""Keeps other sites that are open in the browser away from the server."""

from fastapi import FastAPI
from starlette.datastructures import Headers, MutableHeaders
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.responses import PlainTextResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

READS = ("GET", "HEAD", "OPTIONS")


def guard(app: FastAPI) -> None:
    """Refuse a host name that is not this machine's, a write from another origin, and to be shown
    in the frame of another page.

    A name that a stranger has pointed at 127.0.0.1 would make their page and this server one site.
    A click in a frame that they hide would have the app's own origin.
    """
    app.add_middleware(OwnOriginWrites)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])
    app.add_middleware(NoFrames)


class OwnOriginWrites:
    """A browser names the origin of every write; a program that is no browser names none."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope["method"] not in READS:
            headers = Headers(scope=scope)
            origin = headers.get("origin")
            if origin is not None and origin != f"http://{headers.get('host')}":
                refusal = PlainTextResponse("Not from this page", status_code=403)
                return await refusal(scope, receive, send)
        await self.app(scope, receive, send)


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
