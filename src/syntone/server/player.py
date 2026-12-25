"""What the player of the web app reads and saves."""

import sqlite3
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Body, Depends, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse

from syntone.library import Category, Library, NoSuchTrack, Pulse, Selection, open_library


@dataclass(frozen=True)
class PlayableTrack:
    id: str
    name: str
    category: str
    mood: str
    length: float  # seconds
    loudness: float | None  # LUFS; None for silence
    liked: bool


@dataclass(frozen=True)
class PlayerLibrary:
    """All that the player chooses from, and what it was set to last."""

    categories: list[Category]
    moods: list[str]
    tracks: list[PlayableTrack]  # the newest first
    selection: Selection
    pulse: Pulse


def add_player(app: FastAPI, folder: Path) -> None:
    """Add the routes of the player, on the library in the music folder."""
    routes = APIRouter(prefix="/api")

    def opened() -> Iterator[Library]:
        with open_library(folder) as library:
            yield library

    @app.exception_handler(NoSuchTrack)
    def not_found(_: Request, __: Exception) -> JSONResponse:
        return JSONResponse({"detail": "Not Found"}, 404)

    type Opened = Annotated[Library, Depends(opened)]

    @routes.get("/player")
    def player(library: Opened) -> PlayerLibrary:
        saved = library.player()
        return PlayerLibrary(
            categories=library.categories(),
            moods=library.moods(),
            tracks=[
                PlayableTrack(
                    id=track.id,
                    name=track.name,
                    category=track.category,
                    mood=track.mood,
                    length=track.measured.length,
                    loudness=track.measured.loudness,
                    liked=track.liked,
                )
                for track in library.tracks()
                if track.measured and not track.not_for_me_at
            ],
            selection=saved.selection,
            pulse=saved.pulse,
        )

    @routes.put("/player/selection", status_code=204)
    def save_selection(library: Opened, selection: Selection) -> None:
        try:
            library.set_selection(selection)
        except (sqlite3.IntegrityError, UnicodeEncodeError):
            raise HTTPException(422) from None

    @routes.put("/player/pulse", status_code=204)
    def save_pulse(library: Opened, pulse: Annotated[Pulse, Body()]) -> None:
        library.set_pulse(pulse)

    @routes.get("/tracks/{id}/audio", response_class=FileResponse)
    def audio(library: Opened, id: str) -> FileResponse:
        file = library.audio(library.track(id).id)
        if not file.is_file():
            raise HTTPException(404)
        return FileResponse(file, media_type="audio/flac")

    @routes.get("/tracks/{id}/beats")
    def beats(library: Opened, id: str) -> tuple[float, ...]:
        """Apart from the list of the tracks: a track has hundreds of them."""
        measured = library.track(id).measured
        if not measured:
            raise HTTPException(404)
        return measured.beats

    @routes.put("/tracks/{id}/liked", status_code=204)
    def like(library: Opened, id: str, liked: Annotated[bool, Body(strict=True)]) -> None:
        library.set_liked(id, liked)

    @routes.put("/tracks/{id}/not-for-me", status_code=204)
    def not_for_me(library: Opened, id: str) -> None:
        library.set_not_for_me(id, datetime.now(UTC))

    app.include_router(routes)
