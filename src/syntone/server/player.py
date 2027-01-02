"""What the player of the web app reads and saves."""

import sqlite3
from collections.abc import Generator, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Body, Depends, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse

from syntone.library import (
    Category,
    Library,
    NoSuchMood,
    NoSuchTrack,
    Pulse,
    Selection,
    StillInLibrary,
    open_library,
)
from syntone.server.library_news import LibraryNews


@dataclass(frozen=True)
class PlayableTrack:
    id: str
    name: str
    category: str
    mood: str
    tempo: float | None  # beats a minute; None when no beat was found
    length: float  # seconds
    loudness: float | None  # LUFS; None for silence
    made_at: datetime
    liked: bool
    heard: bool  # judged at least once; until then the track is new
    preset: str | None  # the one it was made from; None for a prompt of its own


@dataclass(frozen=True)
class RemovedTrack:
    """One that is not for me. It can be brought back."""

    id: str
    name: str
    category: str
    mood: str
    removed_at: datetime


@dataclass(frozen=True)
class PlayerLibrary:
    """All that the player chooses from, and what it was set to last."""

    categories: list[Category]
    moods: list[str]
    pulses: dict[str, Pulse]  # how strong the tracks of each mood pulse
    tracks: list[PlayableTrack]  # the newest first
    not_for_me: list[RemovedTrack]  # the last removed first
    selection: Selection
    revision: (
        str  # of the tracks and the pulses; the news of the session tell when it is another one
    )


@contextmanager
def refusing_what_does_not_fit() -> Generator[None]:
    """A category that there is not, or a text with half a letter in it."""
    try:
        yield
    except (sqlite3.IntegrityError, UnicodeEncodeError):
        raise HTTPException(422) from None


def add_player(app: FastAPI, folder: Path, library_news: LibraryNews) -> None:
    """Add the routes of the player, on the library in the music folder."""
    routes = APIRouter(prefix="/api")

    def opened() -> Iterator[Library]:
        with open_library(folder) as library:
            yield library

    @app.exception_handler(NoSuchMood)
    @app.exception_handler(NoSuchTrack)
    def not_found(_: Request, __: Exception) -> JSONResponse:
        return JSONResponse({"detail": "Not Found"}, 404)

    type Opened = Annotated[Library, Depends(opened)]
    type Text = Annotated[str, Body()]

    @routes.get("/player")
    def player(library: Opened) -> PlayerLibrary:
        # Before the tracks: what is changed meanwhile is read once too often, and not missed.
        revision = library_news.read().revision
        tracks = library.tracks(beats=False)
        return PlayerLibrary(
            categories=library.categories(),
            moods=library.moods(),
            pulses=library.pulses(),
            tracks=[
                PlayableTrack(
                    id=track.id,
                    name=track.name,
                    category=track.category,
                    mood=track.mood,
                    tempo=track.measured.tempo,
                    length=track.measured.length,
                    loudness=track.measured.loudness,
                    made_at=track.made_at,
                    liked=track.liked,
                    heard=track.heard,
                    preset=track.preset,
                )
                for track in tracks
                if track.measured and not track.not_for_me_at
            ],
            not_for_me=sorted(
                (
                    RemovedTrack(
                        track.id, track.name, track.category, track.mood, track.not_for_me_at
                    )
                    for track in tracks
                    if track.not_for_me_at
                ),
                key=lambda track: track.removed_at,
                reverse=True,
            ),
            selection=library.selection(),
            revision=revision,
        )

    @routes.put("/player/selection", status_code=204)
    def save_selection(library: Opened, selection: Selection) -> None:
        with refusing_what_does_not_fit():
            library.set_selection(selection)

    @routes.put("/moods/{mood}/pulse", status_code=204)
    def save_pulse(library: Opened, mood: str, pulse: Annotated[Pulse, Body()]) -> None:
        library.set_pulse(mood, pulse)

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

    @routes.put("/tracks/{id}/name")
    def rename(library: Opened, id: str, name: Text) -> str:
        """Answers with the name on screen: without one of its own a track has the given one."""
        with refusing_what_does_not_fit():
            library.set_own_name(id, name.strip() or None)
        return library.track(id).name

    @routes.put("/tracks/{id}/category", status_code=204)
    def set_category(library: Opened, id: str, category: Text) -> None:
        with refusing_what_does_not_fit():
            library.set_category(id, category)

    @routes.put("/tracks/{id}/mood", status_code=204)
    def set_mood(library: Opened, id: str, mood: Text) -> None:
        with refusing_what_does_not_fit():
            library.set_mood(id, mood)

    @routes.put("/tracks/{id}/liked", status_code=204)
    def like(library: Opened, id: str, liked: Annotated[bool, Body(strict=True)]) -> None:
        library.set_liked(id, liked)

    @routes.put("/tracks/{id}/not-for-me", status_code=204)
    def not_for_me(library: Opened, id: str) -> None:
        library.set_not_for_me(id, datetime.now(UTC))

    @routes.delete("/tracks/{id}/not-for-me", status_code=204)
    def bring_back(library: Opened, id: str) -> None:
        """Its name, its like and whether it was heard are as they were."""
        library.set_not_for_me(id, None)

    @routes.delete("/tracks/{id}", status_code=204)
    def delete(library: Opened, id: str) -> None:
        """For good, with its audio, and only when it is not for me."""
        try:
            library.delete(id)
        except StillInLibrary:
            raise HTTPException(409, "Only a track that is not for me can be deleted.") from None

    app.include_router(routes)
