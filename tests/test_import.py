"""`syntone import` moves the prototype's tracks into the library, and leaves their files alone."""

import json
import os
import shutil
import subprocess
import sys
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path

import pytest

from syntone.library import Track, open_library
from syntone.prototype import import_prototype

# The JSON files of the prototype's three tracks, as it wrote them. Their audio is not in git.
PROTOTYPE = Path(__file__).parent / "prototype"
ELECTRONIC, CLASSICAL, CINEMATIC = IDS = (
    "20261221-192507-electronic",
    "20261221-192609-classical",
    "20261221-192706-cinematic",
)


@pytest.fixture
def source(tmp_path: Path) -> Path:
    """The prototype's folder: its three tracks. The import never listens to the audio."""
    source = tmp_path / "prototype"
    source.mkdir()
    for id in IDS:
        shutil.copy(PROTOTYPE / f"{id}.json", source)
        (source / f"{id}.flac").write_bytes(f"the audio of {id}".encode() * 1000)
    return source


@pytest.fixture
def music(tmp_path: Path) -> Path:
    return tmp_path / "music"


def run_import(source: Path, music: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-m", "syntone", "import", str(source)],
        env=os.environ | {"SYNTONE_FOLDER": str(music)},
        capture_output=True,
        text=True,
    )


def imported(source: Path, music: Path) -> str:
    """Import, and give what was said."""
    done = run_import(source, music)
    assert done.returncode == 0, done.stderr
    return done.stdout


def tracks(music: Path) -> dict[str, Track]:
    with open_library(music) as library:
        return {track.id: track for track in library.tracks()}


def content(folder: Path) -> dict[Path, bytes]:
    return {path: path.read_bytes() for path in folder.rglob("*") if path.is_file()}


def change(source: Path, id: str, **changes: object) -> None:
    """Change the JSON file of a track; None takes a field out."""
    path = source / f"{id}.json"
    facts = json.loads(path.read_text()) | changes
    path.write_text(json.dumps({name: fact for name, fact in facts.items() if fact is not None}))


def test_the_three_tracks_have_a_name_a_category_and_a_mood(source: Path, music: Path) -> None:
    said = imported(source, music)

    found = tracks(music)
    assert {id: (track.category, track.mood) for id, track in found.items()} == {
        ELECTRONIC: ("Electronic", "Steady"),
        CLASSICAL: ("Classical", "Calm"),
        CINEMATIC: ("Cinematic", "Calm"),
    }
    assert len({track.name for track in found.values()}) == 3
    for id, track in found.items():
        assert len(track.name.split()) == 2
        assert f"{id}: {track.name}, {track.category} · {track.mood}\n" in said


def test_the_audio_is_copied_and_no_file_of_the_prototype_changes(
    source: Path, music: Path
) -> None:
    before = content(source)

    imported(source, music)

    assert content(source) == before
    assert content(music / "library") == {
        music / "library" / f"{id}.flac": before[source / f"{id}.flac"] for id in IDS
    }


def test_what_the_prototype_knew_of_a_track_is_taken_over_as_it_is(
    source: Path, music: Path
) -> None:
    imported(source, music)

    for id, track in tracks(music).items():
        facts = json.loads((PROTOTYPE / f"{id}.json").read_text())
        assert track.preset == facts["preset"]
        assert track.prompt == facts["prompt"]
        assert track.seed == facts["seed"]
        assert track.model == facts["model"]
        assert track.asked_tempo == facts["bpm_asked"]
        assert track.asked_length == 300
        assert track.made_at == datetime.fromisoformat(facts["made_at"])
        assert track.measured
        assert track.measured.length == facts["duration_s"]
        assert track.measured.sample_rate == facts["sample_rate"]
        assert track.measured.loudness == facts["lufs"]
        assert track.measured.tempo == facts["bpm"]
        assert track.measured.first_beat == facts["first_beat_s"]
        assert track.measured.beats == tuple(facts["beats_s"])
        assert track.measured.beat_fit == facts["beat_fit_ms"]


def test_the_verdicts_come_along_and_no_track_is_new(source: Path, music: Path) -> None:
    change(source, ELECTRONIC, rating="like")
    (source / "rejected").mkdir()
    change(source, CINEMATIC, rating="reject")
    for kind in ("json", "flac"):
        (source / f"{CINEMATIC}.{kind}").rename(source / "rejected" / f"{CINEMATIC}.{kind}")
    rejected_at = datetime(2026, 12, 22, 8, 30, tzinfo=UTC)
    seconds = rejected_at.timestamp()
    os.utime(source / "rejected" / f"{CINEMATIC}.json", (seconds, seconds))
    before = content(source)

    imported(source, music)

    found = tracks(music)
    assert {id for id, track in found.items() if track.liked} == {ELECTRONIC}
    assert {id: track.not_for_me_at for id, track in found.items() if track.not_for_me_at} == {
        CINEMATIC: rejected_at
    }
    assert all(track.heard for track in found.values())
    assert (music / "library" / f"{CINEMATIC}.flac").is_file()
    assert content(source) == before


def test_a_second_import_adds_nothing_and_loses_no_verdict(source: Path, music: Path) -> None:
    change(source, ELECTRONIC, rating="like")
    imported(source, music)
    with open_library(music) as library:
        library.set_liked(ELECTRONIC, False)
        library.set_liked(CLASSICAL, True)
        library.set_own_name(CLASSICAL, "Mine")
        library.set_not_for_me(CINEMATIC, datetime(2026, 12, 24, tzinfo=UTC))
    before, audio = tracks(music), content(music / "library")

    said = imported(source, music)

    assert said.splitlines() == [f"{id}: already in the library" for id in IDS]
    assert tracks(music) == before
    assert content(music / "library") == audio


def test_in_the_music_folder_itself_the_files_stay_where_they_are(
    source: Path, music: Path
) -> None:
    music.mkdir()
    place = source.rename(music / "library")
    before = content(place)

    imported(place, music)

    assert list(tracks(music)) == [CINEMATIC, CLASSICAL, ELECTRONIC]
    assert content(place) == before


@pytest.mark.parametrize(
    ("spoil", "why"),
    [
        (lambda source: (source / f"{CLASSICAL}.flac").unlink(), "it has no audio"),
        (lambda source: (source / f"{CLASSICAL}.json").unlink(), "it has no JSON file"),
        (lambda source: (source / f"{CLASSICAL}.json").write_text("{"), "cannot be used"),
        (lambda source: (source / f"{CLASSICAL}.json").write_text("[]"), "cannot be used"),
        (lambda source: change(source, CLASSICAL, beats_s=None), "has no 'beats_s'"),
        (lambda source: change(source, CLASSICAL, tags=["polka"]), "polka"),
        (lambda source: change(source, CLASSICAL, seed="many"), "does not fit"),
        (lambda source: change(source, CLASSICAL, bpm_asked="fast"), "does not fit"),
    ],
    ids=[
        "no audio",
        "no JSON",
        "half a JSON",
        "a list",
        "not measured",
        "polka",
        "no seed",
        "no tempo",
    ],
)
def test_a_track_that_cannot_be_used_is_said_and_the_others_come(
    source: Path, music: Path, spoil: Callable[[Path], object], why: str
) -> None:
    spoil(source)

    said = imported(source, music)

    [line] = [line for line in said.splitlines() if line.startswith(f"{CLASSICAL}: left out, ")]
    assert why in line
    assert set(tracks(music)) == {ELECTRONIC, CINEMATIC}
    assert {path.stem for path in (music / "library").iterdir()} == {ELECTRONIC, CINEMATIC}


def test_other_audio_in_the_place_of_a_track_is_left_as_it_is(source: Path, music: Path) -> None:
    open_library(music).close()
    place = music / "library" / f"{CLASSICAL}.flac"
    place.write_bytes(b"something else")

    said = imported(source, music)

    assert f"{CLASSICAL}: left out, {place} is there already" in said
    assert place.read_bytes() == b"something else"
    assert set(tracks(music)) == {ELECTRONIC, CINEMATIC}


def test_a_folder_that_is_not_there_or_holds_no_track_is_said(tmp_path: Path) -> None:
    empty = tmp_path / "empty"
    empty.mkdir()

    for source, why in ((tmp_path / "nowhere", "there is no folder"), (empty, "holds no track")):
        done = run_import(source, tmp_path / "music")
        assert done.returncode != 0
        assert why in done.stderr and str(source) in done.stderr
        assert "Traceback" not in done.stderr


def test_a_copy_that_breaks_off_leaves_nothing_and_can_be_done_again(
    source: Path, music: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def break_off(audio: Path, part: Path) -> None:
        part.write_bytes(audio.read_bytes()[:100])
        raise OSError("the disk is full")

    with open_library(music) as library:
        with monkeypatch.context() as patched:
            patched.setattr(shutil, "copyfile", break_off)
            with pytest.raises(OSError, match="full"):
                list(import_prototype(source, library))
        assert library.tracks() == []
        assert list((music / "library").iterdir()) == []

    imported(source, music)
    assert set(tracks(music)) == set(IDS)
