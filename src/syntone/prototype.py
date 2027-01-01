"""The prototype's tracks, moved into the library.

The prototype kept each track as `<id>.flac` with all it knew of it in `<id>.json` beside it, and
moved the two into `rejected/` when the track was not for its listener. Those files are only read.

What was asked for and the rating come from the JSON. What is heard in the audio is measured again:
the prototype put the beats without a clear attack on a straight grid, off the music.
"""

import filecmp
import json
import math
import shutil
import sqlite3
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from soundfile import SoundFileError

from syntone.files import whole_file
from syntone.library import Library, Measurement, NewTrack, NoSuchTrack, NotAudio, Track
from syntone.measure import measure

MOODS = {"Electronic": "Steady", "Classical": "Calm", "Cinematic": "Calm"}


class CannotImport(Exception):
    """Why a track is left out."""


def import_prototype(source: Path, library: Library) -> Iterator[str]:
    """Import every track of the prototype that is not in the library yet; one line on each.

    Its folder may be the library's own `library/`: then the audio is in its place already.
    """
    for folder, rejected in ((source, False), (source / "rejected", True)):
        files = [*folder.glob("*.json"), *folder.glob("*.flac")]
        for id in sorted({file.stem for file in files}):
            try:
                library.track(id)
            except NoSuchTrack:
                pass
            else:
                yield f"{id}: already in the library"
                continue
            try:
                track = _import(folder, id, library, rejected)
            except CannotImport as why:
                yield f"{id}: left out, {why}"
            else:
                yield f"{id}: {track.name}, {track.category} · {track.mood}"


def _import(folder: Path, id: str, library: Library, rejected: bool) -> Track:
    facts, audio = folder / f"{id}.json", folder / f"{id}.flac"
    if not audio.is_file():
        raise CannotImport("it has no audio")
    if not facts.is_file():
        raise CannotImport("it has no JSON file")
    try:
        known = json.loads(facts.read_text())
        new = _asked(id, known)
        rating = known.get("rating")
    except KeyError as missing:
        raise CannotImport(f"its JSON file has no {missing}") from missing
    except (OSError, ValueError, TypeError, AttributeError) as wrong:
        raise CannotImport(f"its JSON file cannot be used: {wrong}") from wrong

    measured = _measured(audio, new.asked_tempo)
    copied = _bring(audio, library.audio(id))
    try:
        return library.add(
            new,
            measured,
            heard=True,  # the prototype's listener has heard them all
            liked=rating == "like",
            # The JSON file was last written when the track was rejected.
            not_for_me_at=datetime.fromtimestamp(facts.stat().st_mtime, UTC) if rejected else None,
        )
    except (sqlite3.Error, ValueError, TypeError, OverflowError) as wrong:
        if copied:
            library.audio(id).unlink()
        raise CannotImport(f"it does not fit the library: {wrong}") from wrong


def _asked(id: str, known: dict[str, Any]) -> NewTrack:
    category = next((name for name in MOODS if name.lower() in known["tags"]), None)
    if category is None:
        raise CannotImport(f"none of its tags is a category: {', '.join(known['tags'])}")
    tempo = known["bpm_asked"]
    if not 0 < tempo < math.inf:
        raise ValueError(f"no track has {tempo} beats a minute")
    return NewTrack(
        id=id,
        category=category,
        mood=MOODS[category],
        preset=known["preset"],
        prompt=known["prompt"],
        seed=known["seed"],
        model=known["model"],
        asked_tempo=tempo,
        asked_length=60 * known["minutes_asked"],
        made_at=datetime.fromisoformat(known["made_at"]),
    )


def _measured(audio: Path, asked_tempo: float) -> Measurement:
    try:
        return measure(audio, asked_tempo)
    # It is no audio; the file cannot be read now; or what is in it cannot be measured.
    except (NotAudio, SoundFileError, ValueError) as wrong:
        raise CannotImport(f"its audio cannot be read: {wrong}") from wrong


def _bring(audio: Path, place: Path) -> bool:
    """Copy the audio to its place, where it appears once it is whole. False: it was there."""
    try:
        if place.exists():
            if not filecmp.cmp(audio, place, shallow=False):
                raise CannotImport(f"{place} is there already and is other audio")
            return False
        with whole_file(place) as part:
            shutil.copyfile(audio, part)
    except OSError as wrong:
        raise CannotImport(f"it cannot be copied: {wrong}") from wrong
    return True
