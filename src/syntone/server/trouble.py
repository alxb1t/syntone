"""Trouble with the library, as the server answers it: 503, and a sentence that says what is wrong,
for the page to show."""

import logging
import sqlite3
from pathlib import Path
from time import monotonic

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from syntone.database import DatabaseRefused, NoLibrary
from syntone.trouble import trouble

log = logging.getLogger(__name__)

QUIET = 60  # seconds. Trouble that was away for so long is logged anew


def tell_trouble(app: FastAPI, folder: Path) -> None:
    """Answer so for every route, on the library in the music folder."""
    told: dict[str, float] = {}  # each trouble, and when it was met last

    @app.exception_handler(NoLibrary)
    @app.exception_handler(DatabaseRefused)
    @app.exception_handler(sqlite3.Error)
    @app.exception_handler(OSError)
    def answer(_: Request, wrong: Exception) -> JSONResponse:
        said = trouble(folder, wrong)
        if not said:
            raise wrong  # a fault of ours: 500, and a traceback in the log
        now = monotonic()
        if now - told.get(said, -QUIET) >= QUIET:  # an open page asks every 2 seconds
            log.warning(said)
        told[said] = now
        return JSONResponse({"detail": said}, 503)
