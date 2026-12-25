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
                for track in library.tracks()
                if track.verdict == Verdict.NEW or track.id in batch or track.id in shown
            ]
        # Two of a batch may be made within one second.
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
                )
                for track in tracks
                if track.measured
            ],
            session=_made_in(newest) if newest and any(t.id in batch for t in tracks) else None,
        )

    @app.put("/api/tracks/{id}/verdict", status_code=204)
    def judge(id: str, verdict: Annotated[Verdict, Body()]) -> None:
        """In place of all that was said of it before. `new` takes back the only one it had."""
        with open_library(folder) as library:
            library.set_verdict(id, verdict, datetime.now(UTC))


def _made_in(session: Session) -> MadeIn | None:
    made = sum(track.state == TrackState.MADE for track in session.tracks)
    if not made or not session.ended_at:
        return None
    cost = None if session.price is None else session.cost()
    return MadeIn(made, session.clock(), cost, session.released_at)
