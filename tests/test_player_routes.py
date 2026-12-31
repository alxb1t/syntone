"""What the web app's player asks the server for, and what it saves there."""

from collections.abc import Iterator
from contextlib import closing
from dataclasses import asdict, replace
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from syntone.clock import Clock
from syntone.database import open_database
from syntone.gpu.pretend import PretendGpu
from syntone.library import Library, Pulse, Selection, open_library
from syntone.runner import Runner
from syntone.server import create_app
from tracks import LANTERN, MEASURED, NOON, another

HERE = "http://127.0.0.1:8787"


@pytest.fixture
def library(tmp_path: Path) -> Iterator[Library]:
    with open_library(tmp_path / "music") as library:
        yield library


@pytest.fixture
def client(library: Library, tmp_path: Path) -> TestClient:
    """The server on the folder of `library`."""
    (tmp_path / "dist/assets").mkdir(parents=True)
    runner = Runner(tmp_path / "music", PretendGpu(), Clock())
    return TestClient(create_app(tmp_path / "dist", runner), base_url=HERE)


def test_the_player_gets_all_it_needs_to_choose_from_at_once(
    client: TestClient, library: Library
) -> None:
    library.add(LANTERN, MEASURED, liked=True)
    library.set_own_name(LANTERN.id, "Rain on the roof")
    library.set_selection(Selection(category="Electronic", mood="Calm"))
    library.set_pulse("Driving", Pulse.OFF)

    answer = client.get("/api/player")

    assert answer.status_code == 200
    assert answer.json() == {
        "categories": [
            {"name": "Electronic", "hue": 200},
            {"name": "Classical", "hue": 25},
            {"name": "Cinematic", "hue": 285},
        ],
        "moods": ["Calm", "Steady", "Driving"],
        "pulses": {"Calm": "Low", "Steady": "Medium", "Driving": "Off"},
        "tracks": [
            {
                "id": LANTERN.id,
                "name": "Rain on the roof",
                "preset": "Night drive",
                "category": "Electronic",
                "mood": "Steady",
                "tempo": 120.779,
                "length": 300.0,
                "loudness": -14.99,
                "made_at": "2026-03-01T09:00:00Z",
                "liked": True,
                "heard": True,
            }
        ],
        "not_for_me": [],
        "selection": {"favourites": False, "category": "Electronic", "mood": "Calm"},
        "revision": library.revision(),
    }


def test_only_tracks_that_can_be_played_are_there_the_newest_first(
    client: TestClient, library: Library
) -> None:
    library.add(another(1), MEASURED)
    library.add(another(2), MEASURED)
    library.add(another(3, made_at=NOON), MEASURED)
    library.add(another(4))  # not measured yet
    library.add(another(5), MEASURED, not_for_me_at=NOON)

    tracks = client.get("/api/player").json()["tracks"]

    assert [track["id"] for track in tracks] == [another(n).id for n in (3, 2, 1)]


def test_a_track_without_a_beat_has_no_tempo_and_one_without_a_verdict_was_not_heard(
    client: TestClient, library: Library
) -> None:
    library.add(LANTERN, replace(MEASURED, tempo=None))

    (track,) = client.get("/api/player").json()["tracks"]

    assert track["tempo"] is None
    assert track["heard"] is False


def test_the_tracks_that_are_not_for_me_are_beside_the_others_the_last_removed_first(
    client: TestClient, library: Library
) -> None:
    library.add(another(1), MEASURED, not_for_me_at=NOON)
    library.add(another(2), MEASURED, not_for_me_at=NOON + timedelta(hours=1))
    library.add(another(3), MEASURED, not_for_me_at=NOON - timedelta(hours=1))
    library.add(another(4), MEASURED)
    library.set_own_name(another(2).id, "Rain on the roof")

    removed = client.get("/api/player").json()["not_for_me"]

    assert [track["id"] for track in removed] == [another(n).id for n in (2, 1, 3)]
    assert removed[0] == {
        "id": another(2).id,
        "name": "Rain on the roof",
        "category": "Electronic",
        "mood": "Steady",
        "removed_at": "2026-03-02T13:00:00Z",
    }


def test_the_list_does_not_read_the_beats(
    client: TestClient, library: Library, tmp_path: Path
) -> None:
    """With 500 tracks that took three quarters of the answer."""
    library.add(LANTERN, MEASURED)
    with closing(open_database(tmp_path / "music/syntone.db")) as database:
        database.execute("UPDATE tracks SET beats = 'whoever reads this fails'")

    assert len(client.get("/api/player").json()["tracks"]) == 1
    assert client.get("/api/session").json()["revision"]


def test_what_the_other_app_writes_is_in_the_next_answer(
    client: TestClient, library: Library
) -> None:
    assert client.get("/api/player").json()["pulses"]["Steady"] == "Medium"

    library.set_pulse("Steady", Pulse.HIGH)

    assert client.get("/api/player").json()["pulses"]["Steady"] == "High"


def test_the_news_say_that_the_other_app_has_changed_a_track(
    client: TestClient, library: Library
) -> None:
    """The page asks for them every 2 seconds, and reads the library at another revision."""
    library.add(LANTERN, MEASURED)
    read = client.get("/api/player").json()["revision"]
    assert client.get("/api/session").json()["revision"] == read

    library.set_liked(LANTERN.id, True)

    news = client.get("/api/session").json()["revision"]
    assert news != read
    assert client.get("/api/player").json()["revision"] == news


def test_the_beats_come_one_track_at_a_time(client: TestClient, library: Library) -> None:
    library.add(another(1), MEASURED)
    library.add(another(2), replace(MEASURED, beats=()))

    assert client.get(f"/api/tracks/{another(1).id}/beats").json() == [0.2064, 0.8785, 1.3782]
    assert client.get(f"/api/tracks/{another(2).id}/beats").json() == []


def test_the_audio_of_a_track_is_handed_out(client: TestClient, library: Library) -> None:
    library.add(LANTERN, MEASURED)
    library.audio(LANTERN.id).write_bytes(b"fLaC and so on")

    answer = client.get(f"/api/tracks/{LANTERN.id}/audio")

    assert answer.content == b"fLaC and so on"
    assert answer.headers["content-type"] == "audio/flac"


@pytest.mark.parametrize("what", ["audio", "beats"])
def test_a_track_that_is_not_there_is_not_found(
    client: TestClient, library: Library, what: str
) -> None:
    library.audio("20260301-090000-stray").write_bytes(b"a file that no track names")

    assert client.get(f"/api/tracks/20260301-090000-stray/{what}").status_code == 404


def test_a_track_whose_file_is_gone_or_that_is_not_measured_is_not_found(
    client: TestClient, library: Library
) -> None:
    library.add(LANTERN)

    assert client.get(f"/api/tracks/{LANTERN.id}/audio").status_code == 404
    assert client.get(f"/api/tracks/{LANTERN.id}/beats").status_code == 404


@pytest.mark.parametrize("strength", ["Off", "Low", "Medium", "High"])
def test_the_pulse_of_a_mood_is_saved(client: TestClient, library: Library, strength: str) -> None:
    answer = client.put("/api/moods/Calm/pulse", json=strength)

    assert answer.status_code == 204
    assert library.pulses() == {"Calm": strength, "Steady": "Medium", "Driving": "High"}


def test_a_mood_that_there_is_not_is_not_found(client: TestClient) -> None:
    assert client.put("/api/moods/Angry/pulse", json="High").status_code == 404


@pytest.mark.parametrize("strength", ["Loud", "", None, 3])
def test_a_strength_that_there_is_not_is_refused(
    client: TestClient, library: Library, strength: object
) -> None:
    assert client.put("/api/moods/Steady/pulse", json=strength).status_code == 422
    assert library.pulses()["Steady"] == Pulse.MEDIUM


@pytest.mark.parametrize(
    "selection",
    [
        Selection(favourites=True),
        Selection(category="Cinematic"),
        Selection(category="Cinematic", mood="Calm"),
        Selection(),
    ],
    ids=str,
)
def test_the_selection_is_saved_and_is_in_the_next_answer(
    client: TestClient, library: Library, selection: Selection
) -> None:
    library.set_selection(Selection(category="Classical", mood="Driving"))

    assert client.put("/api/player/selection", json=asdict(selection)).status_code == 204

    assert library.selection() == selection
    assert client.get("/api/player").json()["selection"] == asdict(selection)


@pytest.mark.parametrize(
    "selection",
    [
        {"favourites": False, "category": "Polka", "mood": None},
        {"favourites": False, "category": None, "mood": "Angry"},
        {"favourites": True, "category": "Cinematic", "mood": None},
        "Cinematic",
    ],
    ids=str,
)
def test_a_selection_that_there_is_not_is_refused(
    client: TestClient, library: Library, selection: object
) -> None:
    library.set_selection(Selection(mood="Calm"))

    assert client.put("/api/player/selection", json=selection).status_code == 422
    assert library.selection() == Selection(mood="Calm")


def test_a_selection_with_half_a_letter_is_refused(client: TestClient) -> None:
    selection = r'{"favourites": false, "category": "\ud800", "mood": null}'
    as_json = {"Content-Type": "application/json"}

    answer = client.put("/api/player/selection", content=selection, headers=as_json)

    assert answer.status_code == 422


def test_a_like_is_saved_and_taken_back(client: TestClient, library: Library) -> None:
    library.add(LANTERN, MEASURED)

    assert client.put(f"/api/tracks/{LANTERN.id}/liked", json=True).status_code == 204
    assert library.track(LANTERN.id).liked
    assert library.track(LANTERN.id).heard
    assert client.get("/api/player").json()["tracks"][0]["liked"] is True

    assert client.put(f"/api/tracks/{LANTERN.id}/liked", json=False).status_code == 204
    assert not library.track(LANTERN.id).liked


def test_a_track_that_is_not_for_me_leaves_the_player_and_its_file_stays(
    client: TestClient, library: Library
) -> None:
    library.add(LANTERN, MEASURED)
    library.audio(LANTERN.id).write_bytes(b"fLaC and so on")
    before = datetime.now(UTC).replace(microsecond=0)

    assert client.put(f"/api/tracks/{LANTERN.id}/not-for-me").status_code == 204

    since = library.track(LANTERN.id).not_for_me_at
    assert since is not None
    assert before <= since <= datetime.now(UTC)
    assert client.get("/api/player").json()["tracks"] == []
    assert library.audio(LANTERN.id).exists()


@pytest.mark.parametrize("heard", [True, False])
def test_a_track_is_brought_back_as_it_was(
    client: TestClient, library: Library, heard: bool
) -> None:
    library.add(LANTERN, MEASURED, liked=True, not_for_me_at=NOON)
    library.set_own_name(LANTERN.id, "Rain on the roof")
    library.set_heard(LANTERN.id, heard)

    assert client.delete(f"/api/tracks/{LANTERN.id}/not-for-me").status_code == 204

    answer = client.get("/api/player").json()
    assert answer["not_for_me"] == []
    (track,) = answer["tracks"]
    assert (track["name"], track["liked"], track["heard"]) == ("Rain on the roof", True, heard)


def test_a_track_that_is_not_for_me_is_deleted_for_good(
    client: TestClient, library: Library
) -> None:
    library.add(LANTERN, MEASURED, not_for_me_at=NOON)
    library.audio(LANTERN.id).write_bytes(b"fLaC and so on")

    assert client.delete(f"/api/tracks/{LANTERN.id}").status_code == 204

    answer = client.get("/api/player").json()
    assert (answer["tracks"], answer["not_for_me"]) == ([], [])
    assert not library.audio(LANTERN.id).exists()
    assert client.get(f"/api/tracks/{LANTERN.id}/audio").status_code == 404
    assert client.delete(f"/api/tracks/{LANTERN.id}").status_code == 404


def test_a_track_that_is_in_the_library_is_not_deleted(
    client: TestClient, library: Library
) -> None:
    before = library.add(LANTERN, MEASURED)
    library.audio(LANTERN.id).write_bytes(b"fLaC and so on")

    assert client.delete(f"/api/tracks/{LANTERN.id}").status_code == 409

    assert library.track(LANTERN.id) == before
    assert library.audio(LANTERN.id).exists()


@pytest.mark.parametrize("id", ["..%2Fmine", "%2E%2E%2Fmine", "mine", "..%5Cmine", "%2E%2E"])
def test_no_address_leads_to_a_file_that_no_track_names(
    client: TestClient, library: Library, tmp_path: Path, id: str
) -> None:
    files = [tmp_path / "music/mine.flac", library.audio("mine")]
    for file in files:
        file.write_bytes(b"mine")

    assert client.delete(f"/api/tracks/{id}").status_code in (404, 405)

    assert all(file.exists() for file in files)


def test_a_track_is_renamed_and_the_answer_is_the_name_it_has_now(
    client: TestClient, library: Library
) -> None:
    given = library.add(LANTERN, MEASURED).name
    address = f"/api/tracks/{LANTERN.id}/name"

    def shown() -> str:
        return client.get("/api/player").json()["tracks"][0]["name"]

    answer = client.put(address, json="  Rain on\u00a0the roof ")
    assert (answer.status_code, answer.json()) == (200, "Rain on\u00a0the roof")
    assert shown() == "Rain on\u00a0the roof"
    assert not library.track(LANTERN.id).heard

    # Without a name of its own it has the given one again.
    answer = client.put(address, json=" ")
    assert (answer.status_code, answer.json()) == (200, given)
    assert shown() == given


@pytest.mark.parametrize("name", ["null", "7", '["a"]', r'"\ud800"', ""])
def test_a_name_that_is_no_text_is_refused(client: TestClient, library: Library, name: str) -> None:
    before = library.add(LANTERN, MEASURED)
    as_json = {"Content-Type": "application/json"}

    answer = client.put(f"/api/tracks/{LANTERN.id}/name", content=name, headers=as_json)

    assert answer.status_code == 422
    assert library.track(LANTERN.id) == before


def test_a_track_gets_another_category_and_another_mood(
    client: TestClient, library: Library
) -> None:
    library.add(LANTERN, MEASURED)

    assert client.put(f"/api/tracks/{LANTERN.id}/category", json="Cinematic").status_code == 204
    assert client.put(f"/api/tracks/{LANTERN.id}/mood", json="Calm").status_code == 204

    (track,) = client.get("/api/player").json()["tracks"]
    assert (track["category"], track["mood"]) == ("Cinematic", "Calm")


@pytest.mark.parametrize("what", ["category", "mood"])
@pytest.mark.parametrize("value", ['"Polka"', '""', "null", "1", r'"\ud800"'])
def test_a_category_or_a_mood_that_there_is_not_is_refused(
    client: TestClient, library: Library, what: str, value: str
) -> None:
    before = library.add(LANTERN, MEASURED)
    as_json = {"Content-Type": "application/json"}

    answer = client.put(f"/api/tracks/{LANTERN.id}/{what}", content=value, headers=as_json)

    assert answer.status_code == 422
    assert library.track(LANTERN.id) == before


def test_a_change_of_a_track_that_is_gone_is_not_found(client: TestClient) -> None:
    assert client.put(f"/api/tracks/{LANTERN.id}/name", json="Mine").status_code == 404
    assert client.put(f"/api/tracks/{LANTERN.id}/category", json="Cinematic").status_code == 404
    assert client.put(f"/api/tracks/{LANTERN.id}/mood", json="Calm").status_code == 404


def test_a_verdict_on_a_track_that_is_gone_is_not_found(client: TestClient) -> None:
    assert client.put(f"/api/tracks/{LANTERN.id}/liked", json=True).status_code == 404
    assert client.put(f"/api/tracks/{LANTERN.id}/not-for-me").status_code == 404
    assert client.delete(f"/api/tracks/{LANTERN.id}/not-for-me").status_code == 404


@pytest.mark.parametrize("what", ["yes", 1, None])
def test_a_like_is_yes_or_no(client: TestClient, library: Library, what: object) -> None:
    library.add(LANTERN, MEASURED)

    assert client.put(f"/api/tracks/{LANTERN.id}/liked", json=what).status_code == 422
    assert not library.track(LANTERN.id).liked


def test_another_site_cannot_save_a_pulse(client: TestClient, library: Library) -> None:
    elsewhere = {"Origin": "http://evil.example"}

    answer = client.put("/api/moods/Steady/pulse", json="High", headers=elsewhere)

    assert answer.status_code == 403
    assert library.pulses()["Steady"] == Pulse.MEDIUM


def test_the_page_itself_can(client: TestClient, library: Library) -> None:
    assert client.put("/api/moods/Steady/pulse", json="High", headers={"Origin": HERE}).is_success
    assert library.pulses()["Steady"] == Pulse.HIGH
