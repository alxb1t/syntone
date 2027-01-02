"""What the page Make asks: the presets, what a GPU costs now, and the session."""

import sqlite3
from typing import Annotated, Any, Self

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field, StringConstraints, model_validator

from syntone.gpu import CannotRent
from syntone.library import Library, NoSuchTrack, Preset, PresetExists, open_library
from syntone.runner import NotGivenBack, Quitting, Runner
from syntone.server.library_news import LibraryNews
from syntone.session import (
    Asked,
    Batch,
    Ending,
    Session,
    SessionRunning,
    SessionTrack,
    State,
    open_sessions,
)

type Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
type Tempo = Annotated[float, Field(ge=40, le=180)]  # beats a minute

# The most that a session can be asked for, which the page reads with the news. A limit is what a
# rental costs when nobody releases it: a slip of the hand, `25` for `0.25`, rents nothing.
MOST_DOLLARS = 5.00  # a spend limit; and a highest price, an hour
MOST_TRACKS = 45  # in a batch: nine presets of five

# The page has the same least value, in web/src/make/numbers.ts.
type Dollars = Annotated[float, Field(ge=0.05, le=MOST_DOLLARS, allow_inf_nan=False)]

# Seconds. With nothing rented it is over in a moment as a rule, and the page can go on at once.
GIVING_UP = 1

NO_SUCH_KIND = "There is no such category or mood."


class NewPreset(BaseModel):
    name: Text
    prompt: Text
    category: str
    mood: str
    tempo: Tempo
    length: Annotated[float, Field(ge=60, le=600)]  # seconds


class AskedTracks(BaseModel):
    """So many tracks of one prompt."""

    preset: Text | None
    prompt: Text
    category: str
    mood: str
    tempo: Tempo
    length: Annotated[float, Field(ge=1, le=600)]  # seconds; tests make short ones
    count: Annotated[int, Field(ge=1, le=5)]


class AskedBatch(BaseModel):
    limit: Dollars
    highest_price: Dollars  # an hour
    tracks: Annotated[list[AskedTracks], Field(min_length=1)]

    @model_validator(mode="after")
    def _has_no_more_tracks(self) -> Self:
        if sum(asked.count for asked in self.tracks) > MOST_TRACKS:
            raise ValueError(f"A batch has at most {MOST_TRACKS} tracks.")
        return self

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


def add_make(app: FastAPI, runner: Runner, library_news: LibraryNews, practice: bool) -> None:
    @app.get("/api/presets")
    def presets() -> list[Preset]:
        with open_library(runner.folder) as library:
            return library.presets()

    @app.post("/api/presets", status_code=201)
    def save_preset(new: NewPreset) -> list[Preset]:
        with open_library(runner.folder) as library:
            try:
                library.save_preset(Preset(**new.model_dump()))
            except PresetExists:
                raise HTTPException(409, f"There is a preset named {new.name} already.") from None
            except sqlite3.IntegrityError:
                raise HTTPException(422, NO_SUCH_KIND) from None
            return library.presets()

    @app.delete("/api/presets")
    def remove_preset(name: str) -> list[Preset]:
        """A name can hold every sign, so it is not a part of the address."""
        with open_library(runner.folder) as library:
            library.remove_preset(name)
            return library.presets()

    @app.get("/api/kinds")
    def kinds() -> dict[str, list[str]]:
        """What a new prompt chooses its category and mood from."""
        with open_library(runner.folder) as library:
            return {
                "categories": [category.name for category in library.categories()],
                "moods": library.moods(),
            }

    @app.get("/api/offers")
    def offers() -> dict[str, Any]:
        """The provider is asked for them, which can take some seconds."""
        try:
            return {"offers": runner.offers(), "why_none": None}
        except CannotRent as why:
            return {"offers": [], "why_none": str(why)}

    @app.get("/api/session")
    def news() -> dict[str, Any]:
        """The newest session, unless it was given up; whether an earlier GPU, of any session, may
        still be rented, why its release is not confirmed, and whether it should have stopped
        itself by now; how many tracks are new; the revision of the library, by which a page
        knows that it has changed; and the most that a session can be asked for. The page reads it
        every 2 seconds. Without the library there are no news but the release: see `trouble.py`."""
        with open_sessions(runner.folder) as sessions:
            newest = sessions.newest()
        shown = runner.known(newest) if newest and _has_something_to_say(newest) else None
        with open_library(runner.folder) as library:
            session = shown and _shown(shown, runner, library)
            known = library_news.read()
        release = _release(runner)
        release["unconfirmed"] |= bool(shown and shown.state == State.UNCONFIRMED)
        return {
            "practice": practice,
            "most": {"amount": MOST_DOLLARS, "tracks": MOST_TRACKS},
            "release": release,
            "session": session,
            "new_tracks": known.new_tracks,
            "revision": known.revision,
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
            raise HTTPException(422, NO_SUCH_KIND) from None
        return news()

    @app.post("/api/session/{id}/stop")
    def stop(id: int) -> dict[str, Any]:
        """Stop now, or give up waiting for a GPU. It answers at once: that it was asked for."""
        try:
            runner.stop(id)
        except LookupError:
            raise HTTPException(409, "This session does not run.") from None
        with open_sessions(runner.folder) as sessions:
            newest = sessions.newest()
        if newest and newest.gpu is None:
            runner.wait(GIVING_UP)
        return news()

    @app.post("/api/release", status_code=202)
    def release() -> dict[str, Any]:
        """Ask now for the release that was not confirmed, and not only after the pause that Syntone
        makes before it tries again by itself. That can take a minute, and is not waited for."""
        runner.release_again()
        return news()

    @app.post("/api/session/{id}/seen")
    def seen(id: int) -> dict[str, Any]:
        """Its summary was left."""
        with open_sessions(runner.folder) as sessions:
            newest = sessions.newest()
            if not newest or newest.id != id or not newest.ended_at:
                raise HTTPException(409, "The newest session is another one, or not over.")
            sessions.set_seen(id)
        return news()


def known_release(runner: Runner) -> dict[str, Any] | None:
    """What the page says of a release, as far as this process knows it without the library. None
    while it does not: then what the page knew before still counts."""
    return _release(runner) if runner.knows_release else None


def _release(runner: Runner) -> dict[str, Any]:
    return {
        "unconfirmed": runner.unconfirmed,
        "asking": runner.releasing,
        "why": runner.why_not_released,
        "should_have_stopped": runner.should_have_stopped,
    }


def _has_something_to_say(session: Session) -> bool:
    """Not one that was given up, when nothing was rented."""
    given_up = session.ending == Ending.GIVEN_UP and session.ended_at
    return session.maybe_rented or not given_up


def _shown(session: Session, runner: Runner, library: Library) -> dict[str, Any]:
    now = runner.clock(session)
    return {
        "id": session.id,
        "limit": session.limit,
        "highest_price": session.highest_price,
        "started_at": session.started_at,
        "state": session.state,
        "tries": session.tries,
        "why_none": runner.why_none(session),
        "maybe_rented": session.maybe_rented,
        "gpu": session.gpu,
        "price": session.price,
        "ending": session.ending,
        "why": session.why,
        "released_at": session.released_at,
        "over": session.ended_at is not None,
        "why_not_over": runner.why_not_over(session),
        "seen": session.seen,  # its summary was left
        "clock": now,  # seconds, as are its steps
        "cost": session.cost(now),  # dollars
        "steps": session.steps,
        "tracks": [_shown_track(track, library) for track in session.tracks],
    }


def _shown_track(track: SessionTrack, library: Library) -> dict[str, Any]:
    try:
        landed = library.track(track.track, beats=False) if track.track else None
    except NoSuchTrack:
        landed = None
    return {
        "number": track.number,
        **vars(track.asked),
        "state": track.state,
        "track": track.track,
        "name": landed.name if landed else None,  # the one it has in the library
        "is_new": landed.is_new if landed else False,
    }
