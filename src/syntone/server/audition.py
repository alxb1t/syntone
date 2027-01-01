"""What the audition asks: the tracks to judge, and the verdict on each."""

from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated

from fastapi import Body, FastAPI, Query

from syntone.library import Verdict, open_library
from syntone.session import Session, TrackState, open_sessions


@dataclass(frozen=True)
class AuditionTrack:
    id: str
    name: str
    category: str
    mood: str
    tempo: float | None  # beats a minute, as measured; None when no beat was found
    length: float  # seconds
    loudness: float | None  # LUFS; None for silence
    preset: str | None  # None for a prompt of its own
    edited: bool  # its prompt is not the one of the preset; not known once that is gone
    verdict: Verdict
    made_at: datetime
    place: int  # in the batch of the newest session, from 1; 0 for a track of none


@dataclass(frozen=True)
class Undo:
    """Goes back to the `verdict` from before, unless the track has another one by now than those
    that the page may have given it: that was given elsewhere since, as in the Mac app."""

    verdict: Verdict
    in_place_of: tuple[Verdict, ...]  # more than one when the page knows not which was saved


@dataclass(frozen=True)
class MadeIn:
    """The newest session, once it is over, and while a track that it made is there."""

    made: int  # tracks
    clock: float  # seconds, until its GPU was released
    cost: float | None  # dollars; None when it is not known
    released_at: datetime | None


@dataclass(frozen=True)
class Audition:
    tracks: list[AuditionTrack]
    session: MadeIn | None


def add_audition(app: FastAPI, folder: Path) -> None:
    """Add the routes of the audition, on the library in the music folder."""

    @app.get("/api/audition")
    def audition(shown: Annotated[tuple[str, ...], Query()] = ()) -> Audition:
        """Every NEW track, the oldest first; and beside them the judged ones of the newest session,
        and the ones that the page has `shown` already, which stay on it."""
        with open_sessions(folder) as sessions:
            newest = sessions.newest()
        batch = {track.track: track.number for track in newest.tracks} if newest else {}
        with open_library(folder) as library:
            prompts = {preset.name: preset.prompt for preset in library.presets()}
            tracks = [
                track
                for track in library.tracks(beats=False)
                if track.is_new or track.id in batch or track.id in shown
            ]
        # Two of a batch may be made within one second. The page puts a track back by the same rule,
        # `isBefore` in web/src/audition/rule.ts.
        tracks.sort(key=lambda track: (track.made_at, batch.get(track.id, 0), track.id))
        return Audition(
            tracks=[
                AuditionTrack(
                    id=track.id,
                    name=track.name,
                    category=track.category,
                    mood=track.mood,
                    tempo=track.measured.tempo,
                    length=track.measured.length,
                    loudness=track.measured.loudness,
                    preset=track.preset,
                    edited=prompts.get(track.preset or "", track.prompt) != track.prompt,
                    verdict=track.verdict,
                    made_at=track.made_at,
                    place=batch.get(track.id, 0),
                )
                for track in tracks
                if track.measured
            ],
            session=_made_in(newest) if newest and any(t.id in batch for t in tracks) else None,
        )

    @app.put("/api/tracks/{id}/verdict")
    def judge(id: str, said: Annotated[Verdict | Undo, Body()]) -> Verdict:
        """A verdict comes in place of all that was said of it before. Answers with the one that the
        track has then."""
        verdict, only = (said.verdict, said.in_place_of) if isinstance(said, Undo) else (said, None)
        with open_library(folder) as library:
            return library.set_verdict(id, verdict, datetime.now(UTC), in_place_of=only)


def _made_in(session: Session) -> MadeIn | None:
    made = sum(track.state == TrackState.MADE for track in session.tracks)
    if not made or not session.ended_at:
        return None
    cost = None if session.price is None else session.cost()
    return MadeIn(made, session.clock(), cost, session.released_at)
