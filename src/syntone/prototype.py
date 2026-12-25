"""The prototype's tracks, moved into the library.

The prototype kept each track as `<id>.flac` with all it knew of it in `<id>.json` beside it, and
moved the two into `rejected/` when the track was not for its listener. Those files are only read.
"""

import filecmp
import json
import os
import shutil
import sqlite3
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from syntone.library import Library, Measurement, NewTrack, NoSuchTrack, Track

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
        new, measured = _asked(id, known), _measured(known)
        rating = known.get("rating")
    except KeyError as missing:
        raise CannotImport(f"its JSON file has no {missing}") from missing
    except (ValueError, TypeError, AttributeError) as wrong:
        raise CannotImport(f"its JSON file cannot be used: {wrong}") from wrong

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
    except (sqlite3.IntegrityError, ValueError, TypeError) as wrong:
        if copied:
            library.audio(id).unlink()
        raise CannotImport(f"it does not fit the library: {wrong}") from wrong


def _asked(id: str, known: dict[str, Any]) -> NewTrack:
    category = next((name for name in MOODS if name.lower() in known["tags"]), None)
    if category is None:
        raise CannotImport(f"none of its tags is a category: {', '.join(known['tags'])}")
    return NewTrack(
        id=id,
        category=category,
        mood=MOODS[category],
        preset=known["preset"],
        prompt=known["prompt"],
        seed=known["seed"],
        model=known["model"],
        asked_tempo=known["bpm_asked"],
        asked_length=60 * known["minutes_asked"],
        made_at=datetime.fromisoformat(known["made_at"]),
    )


def _measured(known: dict[str, Any]) -> Measurement:
    return Measurement(
        length=known["duration_s"],
        sample_rate=known["sample_rate"],
        loudness=known["lufs"],
        tempo=known["bpm"],
        first_beat=known["first_beat_s"],
        beats=tuple(known["beats_s"]),
        beat_fit=known["beat_fit_ms"],
    )


def _bring(audio: Path, place: Path) -> bool:
    """Copy the audio to its place, where it appears once it is whole. False: it was there."""
    if place.exists():
        if not filecmp.cmp(audio, place, shallow=False):
            raise CannotImport(f"{place} is there already and is other audio")
        return False
    part = place.with_name(f".{place.name}.part")
    try:
        shutil.copyfile(audio, part)
        os.replace(part, place)
    finally:
        part.unlink(missing_ok=True)
    return True
