"""What the page Make asks: the presets, what a GPU costs now, and the session."""

import sqlite3
from typing import Annotated, Any

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field, StringConstraints

from syntone.gpu import CannotRent
from syntone.library import NoSuchTrack, Preset, open_library
from syntone.runner import NotGivenBack, Quitting, Runner
from syntone.session import Asked, Batch, Session, SessionRunning, State, open_sessions

type Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
type Dollars = Annotated[float, Field(gt=0, allow_inf_nan=False)]


class AskedTracks(BaseModel):
    """So many tracks of one prompt."""

    preset: Text | None
    prompt: Text
    category: str
    mood: str
    tempo: Annotated[float, Field(ge=20, le=300)]
    length: Annotated[float, Field(ge=1, le=600)]  # seconds
    count: Annotated[int, Field(ge=1, le=5)]


class AskedBatch(BaseModel):
    limit: Dollars
    highest_price: Dollars  # an hour
    tracks: Annotated[list[AskedTracks], Field(min_length=1)]

    def batch(self) -> Batch:
        return Batch(
            limit=self.limit,
            highest_price=self.highest_price,
            tracks=tuple(
                Asked(**asked.model_dump(exclude={"count"}))
                for asked in self.tracks
                for _ in range(asked.count)
            ),
        )


def add_make(app: FastAPI, runner: Runner, practice: bool) -> None:
    @app.get("/api/presets")
    def presets() -> list[Preset]:
        with open_library(runner.folder) as library:
            return library.presets()

    @app.get("/api/offers")
    def offers() -> dict[str, Any]:
        """The provider is asked for them, which can take some seconds."""
        try:
            return {"offers": runner.offers(), "why_none": None}
        except CannotRent as why:
            return {"offers": [], "why_none": str(why)}

    @app.get("/api/session")
    def news() -> dict[str, Any]:
        """The newest session, until its summary was left, and whether an earlier GPU, of any
        session, may still be rented. The page reads it every 2 seconds."""
        with open_sessions(runner.folder) as sessions:
            newest = sessions.newest()
        shown = newest if newest and not newest.seen else None
        return {
            "practice": practice,
            "release": {
                "unconfirmed": runner.unconfirmed
                or bool(shown and shown.state == State.UNCONFIRMED),
                "asking": runner.releasing,
            },
            "session": shown and _shown(shown, runner),
        }

    @app.post("/api/session", status_code=201)
    def start(asked: AskedBatch) -> dict[str, Any]:
        """The one way to a rental: the operator has confirmed this batch, limit and price."""
        try:
            runner.start(asked.batch())
        except SessionRunning:
            raise HTTPException(409, "A session is running already.") from None
        except Quitting:
            raise HTTPException(409, "Syntone is being quit.") from None
        except NotGivenBack as why:
            raise HTTPException(409, str(why)) from None
        except sqlite3.IntegrityError:
            raise HTTPException(422, "There is no such category or mood.") from None
        return news()

    @app.post("/api/session/{id}/stop")
    def stop(id: int) -> dict[str, Any]:
        """Stop now, or give up waiting for a GPU. It answers at once: that it was asked for."""
        try:
            runner.stop(id)
        except LookupError:
            raise HTTPException(409, "This session does not run.") from None
        return news()

    @app.post("/api/release", status_code=202)
    def release() -> dict[str, Any]:
        """Ask once more for the release that was not confirmed. That can take a minute, and is not
        waited for."""
        runner.release_again()
        return news()

    @app.post("/api/session/{id}/seen", status_code=204)
    def seen(id: int) -> None:
        """Its summary was left."""
        with open_sessions(runner.folder) as sessions:
            newest = sessions.newest()
            if not newest or newest.id != id or not newest.ended_at:
                raise HTTPException(409, "The newest session is another one, or not over.")
            sessions.set_seen(id)


def _shown(session: Session, runner: Runner) -> dict[str, Any]:
    now = runner.clock(session)
    with open_library(runner.folder) as library:

        def name(id: str | None) -> str | None:
            """The name it has once it is in the library."""
            try:
                return library.track(id).name if id else None
            except NoSuchTrack:
                return None

        tracks = [
            {
                "number": track.number,
                **vars(track.asked),
                "state": track.state,
                "track": track.track,
                "name": name(track.track),
            }
            for track in session.tracks
        ]
    return {
        "id": session.id,
        "limit": session.limit,
        "highest_price": session.highest_price,
        "started_at": session.started_at,
        "state": session.state,
        "tries": session.tries,
        "gpu": session.gpu,
        "price": session.price,
        "ending": session.ending,
        "why": session.why,
        "released_at": session.released_at,
        "over": session.ended_at is not None,
        "clock": now,  # seconds, as are its steps
        "cost": session.cost(now),  # dollars
        "steps": session.steps,
        "tracks": tracks,
    }
