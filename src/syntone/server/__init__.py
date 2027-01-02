"""The local server. Each area of it has its own module of routes, put together here."""

from pathlib import Path

from fastapi import FastAPI

from syntone.gpu.pretend import PretendGpu
from syntone.runner import Runner
from syntone.server.audition import add_audition
from syntone.server.door import Door
from syntone.server.guard import guard
from syntone.server.library_news import LibraryNews
from syntone.server.make import add_make, known_release
from syntone.server.pages import add_pages
from syntone.server.player import add_player
from syntone.server.practice import add_practice
from syntone.server.trouble import tell_trouble


def create_app(built: Path, runner: Runner, practice: PretendGpu | None = None) -> FastAPI:
    """The server on the web app in `built`, the folder `npm run build` writes, and on the music
    folder of `runner`. `practice` is the GPU of `runner` when that is a pretend one.

    It lets in who comes by its link, which `syntone.server.door.link` gives. The key in that is in
    the music folder, so the start opens the library first and then calls this."""
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    door = app.state.door = Door(runner.folder)
    guard(app, door)
    tell_trouble(app, runner.folder, lambda: {"release": known_release(runner)})
    library_news = app.state.library_news = LibraryNews(runner.folder)
    add_player(app, runner.folder, library_news)
    add_make(app, runner, library_news, practice=practice is not None)
    add_audition(app, runner.folder)
    if practice:
        add_practice(app, practice)
    add_pages(app, built, door)  # last: it answers every address that no other route has
    return app
