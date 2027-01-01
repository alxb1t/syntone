"""What the audition asks the server for, and the verdicts it saves there."""

import sqlite3
from collections.abc import Iterator
from contextlib import closing
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from pathlib import Path
from threading import Event, Thread
from typing import Any

import pytest
from fastapi.testclient import TestClient

from batches import BATCH
from batches import LANTERN as LANTERN_HOURS
from clocks import JumpingClock
from syntone.database import open_database
from syntone.gpu.pretend import SCENARIOS, PretendGpu
from syntone.library import Library, Track, Verdict, make_library
from syntone.runner import Runner
from syntone.server import create_app
from syntone.session import Batch, Sessions, open_sessions
from tracks import LANTERN, MEASURED, NOON, another


@pytest.fixture
def library(tmp_path: Path) -> Iterator[Library]:
    with make_library(tmp_path) as library:
        yield library


@pytest.fixture
def gpu() -> PretendGpu:
    gpu = PretendGpu(clock=JumpingClock())
    gpu.play(SCENARIOS[0])
    return gpu


@pytest.fixture
def runner(library: Library, gpu: PretendGpu, tmp_path: Path) -> Runner:
    return Runner(tmp_path, gpu, JumpingClock())


@pytest.fixture
def client(runner: Runner, tmp_path: Path) -> TestClient:
    (tmp_path / "dist/assets").mkdir(parents=True)
    return TestClient(create_app(tmp_path / "dist", runner), base_url="http://127.0.0.1:8787")


def audition(client: TestClient, *shown: str) -> Any:
    answer = client.get("/api/audition", params={"shown": shown})
    assert answer.status_code == 200, answer.text
    return answer.json()


def ids(client: TestClient, *shown: str) -> list[str]:
    return [track["id"] for track in audition(client, *shown)["tracks"]]


def test_the_new_tracks_are_there_the_oldest_first(client: TestClient, library: Library) -> None:
    for number, day in enumerate((2, 3, 1)):
        library.add(another(number, made_at=datetime(2026, 3, day, tzinfo=UTC)), MEASURED)
    library.add(another(3), MEASURED, heard=True)
    library.add(another(4), MEASURED, liked=True)
    library.add(another(5), MEASURED, not_for_me_at=NOON)
    library.add(another(6))  # it cannot be played yet

    assert ids(client) == [another(number).id for number in (2, 0, 1)]
    assert audition(client)["session"] is None


def test_each_track_has_what_its_card_says(client: TestClient, library: Library) -> None:
    glass = next(preset for preset in library.presets() if preset.name == "Glass grid")
    library.add(another(1, preset=glass.name, prompt=glass.prompt), MEASURED)
    library.add(another(2, preset=glass.name, prompt="slower"), replace(MEASURED, tempo=None))
    library.add(another(3, preset="Gone since", prompt="slower"), MEASURED)
    library.add(another(4, preset=None), MEASURED)
    library.set_own_name(another(1).id, "Thin Wire")

    first, *others = audition(client)["tracks"]

    assert first == {
        "id": another(1).id,
        "name": "Thin Wire",
        "category": "Electronic",
        "mood": "Steady",
        "tempo": 120.779,
        "length": 300.0,
        "loudness": -14.99,
        "preset": "Glass grid",
        "edited": False,
        "verdict": "new",
        "made_at": "2026-03-01T09:00:00Z",
        "place": 0,
    }
    assert [(track["preset"], track["edited"]) for track in others] == [
        ("Glass grid", True),
        ("Gone since", False),  # nobody knows
        (None, False),
    ]
    assert others[0]["tempo"] is None


def test_tracks_that_the_page_shows_stay_with_the_verdict_they_have_now(
    client: TestClient, library: Library
) -> None:
    for number in range(4):
        library.add(another(number), MEASURED)
    library.set_liked(another(1).id, True)
    library.set_not_for_me(another(2).id, NOON)
    library.set_verdict(another(3).id, Verdict.KEPT, NOON)

    shown = audition(client, another(2).id, another(1).id, "20260301-090000-none")["tracks"]

    assert [(track["id"], track["verdict"]) for track in shown] == [
        (another(0).id, "new"),
        (another(1).id, "liked"),
        (another(2).id, "not for me"),
    ]


@pytest.mark.usefixtures("measured_at_once")
def test_all_tracks_of_the_newest_session_are_there_in_the_order_of_the_batch(
    client: TestClient, library: Library, runner: Runner
) -> None:
    # Of another category than the first of the batch: both may be made within one second.
    runner.start(Batch(limit=0.25, highest_price=0.3, tracks=(LANTERN_HOURS,)))
    assert runner.wait(60)
    (earlier,) = library.tracks()
    library.set_liked(earlier.id, True)
    library.add(another(1), MEASURED)  # NEW since long before
    runner.start(BATCH)
    assert runner.wait(60)
    made = {track.id for track in library.tracks()} - {earlier.id, another(1).id}
    batch = sorted(made, key=lambda id: id[-1])  # its place
    library.set_not_for_me(batch[0], NOON)
    library.set_liked(batch[2], True)

    answer = audition(client)

    assert [(track["id"], track["verdict"]) for track in answer["tracks"]] == [
        (another(1).id, "new"),
        (batch[0], "not for me"),
        (batch[1], "new"),
        (batch[2], "liked"),
    ]
    assert [track["place"] for track in answer["tracks"]] == [0, 1, 2, 3]


@pytest.mark.usefixtures("measured_at_once")
def test_the_newest_session_says_what_it_made_and_cost(client: TestClient, runner: Runner) -> None:
    during: list[object] = []
    clock = JumpingClock(lambda: during.append(audition(client)["session"]))
    runner = Runner(runner.folder, PretendGpu(clock=clock), clock)
    before = datetime.now(UTC) - timedelta(seconds=1)
    runner.start(BATCH)
    assert runner.wait(60)

    session = audition(client)["session"]

    assert set(during) == {None}  # not before it is over
    assert before <= datetime.fromisoformat(session.pop("released_at")) <= datetime.now(UTC)
    news = client.get("/api/session").json()["session"]
    assert session == {"made": 3, "clock": news["clock"], "cost": news["cost"]}


@pytest.mark.usefixtures("measured_at_once")
def test_a_cost_that_is_not_known_is_not_said_to_be_none(
    client: TestClient, runner: Runner, monkeypatch: pytest.MonkeyPatch
) -> None:
    runner.start(BATCH)
    assert runner.wait(60)
    with open_sessions(runner.folder) as sessions:
        session = sessions.newest()
    assert session
    monkeypatch.setattr(Sessions, "newest", lambda _: replace(session, price=None))

    assert audition(client)["session"]["cost"] is None


@pytest.mark.usefixtures("measured_at_once")
def test_a_session_of_which_no_track_is_there_is_not_told(
    client: TestClient, library: Library, runner: Runner, tmp_path: Path
) -> None:
    runner.start(BATCH)
    assert runner.wait(60)
    with closing(sqlite3.connect(tmp_path / "syntone.db", autocommit=True)) as database:
        database.execute("DELETE FROM verdicts")
        database.execute("DELETE FROM tracks")
    library.add(LANTERN, MEASURED)

    assert ids(client) == [LANTERN.id]
    assert audition(client)["session"] is None


@pytest.mark.parametrize("verdict", Verdict)
def test_a_verdict_is_saved(client: TestClient, library: Library, verdict: Verdict) -> None:
    library.add(LANTERN, MEASURED, liked=True)
    before = datetime.now(UTC).replace(microsecond=0)

    answer = client.put(f"/api/tracks/{LANTERN.id}/verdict", json=verdict)

    assert answer.status_code == 200
    assert answer.json() == verdict
    track = library.track(LANTERN.id)
    assert track.verdict == verdict
    if verdict == Verdict.NOT_FOR_ME:
        assert track.not_for_me_at
        assert before <= track.not_for_me_at <= datetime.now(UTC)
    (shown,) = audition(client, LANTERN.id)["tracks"]
    assert shown["verdict"] == verdict


def undo(client: TestClient, verdict: Verdict, *, in_place_of: list[Verdict]) -> object:
    """Gives the verdict that stands then."""
    body = {"verdict": verdict, "in_place_of": in_place_of}
    answer = client.put(f"/api/tracks/{LANTERN.id}/verdict", json=body)
    assert answer.status_code == 200, answer.text
    return answer.json()


@pytest.mark.parametrize("given", [Verdict.LIKED, Verdict.KEPT, Verdict.NOT_FOR_ME])
def test_undo_takes_back_the_verdict_that_it_names(
    client: TestClient, library: Library, given: Verdict
) -> None:
    library.add(LANTERN, MEASURED)
    before = library.track(LANTERN.id)
    client.put(f"/api/tracks/{LANTERN.id}/verdict", json=given)

    assert undo(client, Verdict.NEW, in_place_of=[given]) == "new"

    assert library.track(LANTERN.id) == before


def test_undo_takes_back_any_of_the_verdicts_that_it_names(
    client: TestClient, library: Library
) -> None:
    """The page names two when it was not told whether the second was saved."""
    library.add(LANTERN, MEASURED, heard=True)

    assert undo(client, Verdict.NEW, in_place_of=[Verdict.LIKED, Verdict.KEPT]) == "new"

    assert library.track(LANTERN.id).verdict == Verdict.NEW


def test_undo_leaves_a_verdict_that_was_given_elsewhere_since(
    client: TestClient, library: Library
) -> None:
    library.add(LANTERN, MEASURED)
    client.put(f"/api/tracks/{LANTERN.id}/verdict", json="kept")
    library.set_liked(LANTERN.id, True)  # as the Mac app does
    since = library.track(LANTERN.id)

    assert undo(client, Verdict.NEW, in_place_of=[Verdict.KEPT]) == "liked"

    assert library.track(LANTERN.id) == since


def test_between_the_look_of_undo_and_its_write_nobody_else_writes(
    client: TestClient, library: Library, monkeypatch: pytest.MonkeyPatch
) -> None:
    library.add(LANTERN, MEASURED, heard=True)
    really, pressed = Library.track, Event()

    def like() -> None:
        pressed.set()
        library.set_liked(LANTERN.id, True)

    other = Thread(target=like)

    def track(looking: Library, id: str) -> Track:
        seen = really(looking, id)
        monkeypatch.undo()
        other.start()
        assert pressed.wait(20)
        other.join(0.2)  # the like comes now, unless it has to wait
        return seen

    monkeypatch.setattr(Library, "track", track)
    undo(client, Verdict.NEW, in_place_of=[Verdict.KEPT])
    other.join(20)

    assert library.track(LANTERN.id).liked


@pytest.mark.parametrize(
    "verdict",
    [
        "loved",
        "",
        None,
        True,
        {"verdict": "new"},
        {"verdict": "new", "in_place_of": ["loved"]},
        {"verdict": "new", "in_place_of": "kept"},
    ],
)
def test_a_verdict_that_there_is_not_is_refused(
    client: TestClient, library: Library, verdict: object
) -> None:
    library.add(LANTERN, MEASURED)

    assert client.put(f"/api/tracks/{LANTERN.id}/verdict", json=verdict).status_code == 422
    assert library.track(LANTERN.id).verdict == Verdict.NEW


def test_a_verdict_on_a_track_that_is_gone_is_not_found(client: TestClient) -> None:
    assert client.put(f"/api/tracks/{LANTERN.id}/verdict", json="kept").status_code == 404


def test_another_site_cannot_judge(client: TestClient, library: Library) -> None:
    library.add(LANTERN, MEASURED)

    answer = client.put(
        f"/api/tracks/{LANTERN.id}/verdict", json="kept", headers={"Origin": "http://evil.example"}
    )

    assert answer.status_code == 403
    assert library.track(LANTERN.id).verdict == Verdict.NEW


def test_no_answer_reads_the_beats(client: TestClient, library: Library, tmp_path: Path) -> None:
    """The page asks after every verdict, and with 500 tracks they take most of the time."""
    library.add(LANTERN, MEASURED)
    with closing(open_database(tmp_path / "syntone.db")) as database:
        database.execute("UPDATE tracks SET beats = 'whoever reads this fails'")

    assert ids(client) == [LANTERN.id]
