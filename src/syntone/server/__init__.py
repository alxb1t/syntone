"""The local server. Each area of it has its own module of routes, put together here."""

from pathlib import Path

from fastapi import FastAPI

from syntone.runner import Runner
from syntone.server.guard import guard
from syntone.server.make import add_make
from syntone.server.pages import add_pages


def create_app(built: Path, runner: Runner, practice: bool = False) -> FastAPI:
    """The server on the web app in `built`, the folder `npm run build` writes."""
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    guard(app)
    add_make(app, runner, practice)
    add_pages(app, built)  # last: it answers every address that no other route has
    return app
