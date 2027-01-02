"""What the page Make asks of the server: the presets, the price, and the session that runs."""

import sqlite3
from collections.abc import Callable
from datetime import UTC, datetime
from math import inf
from pathlib import Path
from threading import Event
from typing import Any

import pytest
from fastapi.testclient import TestClient

from clocks import JumpingClock
from servers import browser
from session_scenarios import only_when_asked, until
from syntone import runner as runner_module
from syntone.gpu import CannotRent, Gpu, NoStock, NotRented, Rental, Step
from syntone.gpu.pretend import SCENARIOS, PretendGpu, Scenario
from syntone.gpu.runpod import NO_KEY, RunPodGpu
from syntone.library import Verdict, make_library, open_library
from syntone.runner import Runner
from syntone.server import create_app
from syntone.session import Sessions
from tracks import LANTERN, MEASURED, NOON

pytestmark = pytest.mark.usefixtures("measured_at_once")

TRACK = {
    "preset": "Glass grid",
    "prompt": "soft steady kick",
    "category": "Electronic",
    "mood": "Steady",
    "tempo": 120,
    "length": 10,
    "count": 2,
}
NEWS = {"practice", "most", "release", "session", "new_tracks", "revision"}
NOT_RENTED = {"unconfirmed": False, "asking": False, "why": None, "should_have_stopped": False}
ONE = TRACK | {"count": 1}
BATCH = {"limit": 0.25, "highest_price": 0.3, "tracks": [TRACK]}


@pytest.fixture
def clock() -> JumpingClock:
    return JumpingClock()


@pytest.fixture
def gpu(clock: JumpingClock) -> Gpu:
    return PretendGpu(clock=clock, scenario=SCENARIOS[0])


@pytest.fixture
def runner(tmp_path: Path, gpu: Gpu, clock: JumpingClock) -> Runner:
    make_library(tmp_path).close()
    return Runner(tmp_path, gpu, clock)


@pytest.fixture
def client(tmp_path: Path, runner: Runner, gpu: Gpu) -> TestClient:
    practice = gpu if isinstance(gpu, PretendGpu) else None
    built = tmp_path / "dist"
    (built / "assets").mkdir(parents=True)
    return browser(create_app(built, runner, practice))


def get(client: TestClient, address: str) -> Any:
    answer = client.get(address)
    assert answer.status_code == 200, answer.text
    return answer.json()


def test_the_presets_are_those_of_the_library(client: TestClient) -> None:
    presets = get(client, "/api/presets")

    assert len(presets) == 9
    assert presets[1]["name"] == "Glass grid"
    assert set(presets[1]) == {"name", "prompt", "category", "mood", "tempo", "length"}


def test_the_kinds_are_those_that_a_track_can_have(client: TestClient) -> None:
    assert get(client, "/api/kinds") == {
        "categories": ["Electronic", "Classical", "Cinematic"],
        "moods": ["Calm", "Steady", "Driving"],
    }


PRESET = {
    "name": " Rain / drive? ",
    "prompt": "soft kick, warm pads",
    "category": "Electronic",
    "mood": "Steady",
    "tempo": 120,
    "length": 60,
}


def test_a_preset_is_saved_and_removed(client: TestClient) -> None:
    starters = get(client, "/api/presets")

    saved = client.post("/api/presets", json=PRESET)

    assert saved.status_code == 201, saved.text
    assert saved.json() == [*starters, PRESET | {"name": "Rain / drive?"}]
    assert get(client, "/api/presets") == saved.json()

    removed = client.delete("/api/presets", params={"name": "Rain / drive?"})

    assert (removed.status_code, removed.json()) == (200, starters)
    assert get(client, "/api/presets") == starters


def test_a_preset_with_a_name_that_is_taken_is_refused_with_the_reason(client: TestClient) -> None:
    starters = get(client, "/api/presets")

    refused = client.post("/api/presets", json=PRESET | {"name": "Glass grid"})

    assert refused.status_code == 409
    assert refused.json() == {"detail": "There is a preset named Glass grid already."}
    assert get(client, "/api/presets") == starters


@pytest.mark.parametrize(
    "wrong",
    [
        {"name": " "},
        {"prompt": " "},
        {"tempo": 39},
        {"tempo": 181},
        {"length": 59},
        {"length": 601},
        {"category": "Polka"},
        {"mood": "Sleepy"},
    ],
    ids=str,
)
def test_a_preset_that_cannot_be_made_is_refused(client: TestClient, wrong: dict) -> None:
    assert client.post("/api/presets", json=PRESET | wrong).status_code == 422
    assert len(get(client, "/api/presets")) == 9


def test_the_offers_have_price_and_stock(client: TestClient) -> None:
    assert get(client, "/api/offers") == {
        "offers": [{"gpu": "Pretend GPU", "price": 0.25, "in_stock": True, "beside": 0, "kept": 0}],
        "why_none": None,
    }


def test_before_the_first_session_there_is_none(client: TestClient) -> None:
    news = get(client, "/api/session")
    assert news.pop("revision")
    assert news == {
        "practice": True,
        "most": {"amount": 5.0, "tracks": 45},
        "release": NOT_RENTED,
        "session": None,
        "new_tracks": 0,
    }


def test_a_batch_that_was_confirmed_is_made(client: TestClient, runner: Runner) -> None:
    begun = client.post("/api/session", json=BATCH)
    assert begun.status_code == 201, begun.text
    assert begun.json()["session"]["limit"] == 0.25

    assert runner.wait(60)
    session = get(client, "/api/session")["session"]
    assert (session["state"], session["ending"], session["over"]) == ("released", "done", True)
    assert (session["gpu"], session["price"]) == ("Pretend GPU", 0.25)
    assert session["clock"] == pytest.approx(390.6)
    assert session["cost"] == pytest.approx(0.25 * 390.6 / 3600)
    assert session["steps"][3] == {
        "name": "making",
        "track": 1,
        "started": 360,
        "ended": pytest.approx(362.8),
    }
    with open_library(runner.folder) as library:
        names = {track.id: track.name for track in library.tracks()}
    assert session["tracks"] == [
        {
            "number": number,
            "preset": "Glass grid",
            "prompt": "soft steady kick",
            "category": "Electronic",
            "mood": "Steady",
            "tempo": 120,
            "length": 10,
            "state": "made",
            "track": id,
            "name": names[id],
            "is_new": True,
        }
        for number, id in enumerate(sorted(names), start=1)
    ]


def test_while_it_runs_its_clock_and_cost_are_those_of_now(
    client: TestClient, clock: JumpingClock, runner: Runner
) -> None:
    seen: list[dict] = []
    clock.at_wait = lambda: seen.append(get(client, "/api/session")["session"])

    client.post("/api/session", json=BATCH)
    assert runner.wait(60)

    loading = seen[1]
    assert (loading["state"], loading["steps"][-1]["name"]) == ("running", "loading")
    assert (loading["clock"], loading["over"]) == (300, False)
    assert loading["cost"] == pytest.approx(0.25 * 300 / 3600)
    assert [track["name"] for track in loading["tracks"]] == [None, None]


def test_another_batch_is_refused_while_one_is_made(
    client: TestClient, clock: JumpingClock, runner: Runner
) -> None:
    answers: list[int] = []
    clock.at_wait = lambda: answers.append(client.post("/api/session", json=BATCH).status_code)

    client.post("/api/session", json=BATCH)
    assert runner.wait(60)

    assert set(answers) == {409}


def test_a_session_is_told_also_after_its_summary_was_left(
    client: TestClient, runner: Runner
) -> None:
    client.post("/api/session", json=BATCH)
    assert runner.wait(60)
    before = get(client, "/api/session")
    assert before["session"]["seen"] is False

    left = client.post(f"/api/session/{before['session']['id']}/seen")

    assert left.status_code == 200
    assert left.json() == before | {"session": before["session"] | {"seen": True}}
    assert get(client, "/api/session") == left.json()


def test_the_new_tracks_are_counted_and_each_track_of_the_session_says_whether_it_is_one(
    client: TestClient, clock: JumpingClock, runner: Runner
) -> None:
    def said() -> tuple:
        news = get(client, "/api/session")
        return news["new_tracks"], *(track["is_new"] for track in news["session"]["tracks"])

    during: list[tuple] = []
    clock.at_wait = lambda: during.append(said())
    with open_library(runner.folder) as library:
        library.add(LANTERN, MEASURED)  # of long before
        client.post("/api/session", json=BATCH)
        assert runner.wait(60)
        assert during[0] == (1, False, False)  # there is none yet
        ids = [track["track"] for track in get(client, "/api/session")["session"]["tracks"]]

        assert said() == (3, True, True)
        library.set_liked(ids[0], True)  # as Listen and the bar do
        assert said() == (2, False, True)
        library.set_verdict(ids[1], Verdict.NOT_FOR_ME, NOON)
        library.set_heard(LANTERN.id, True)
        assert said() == (0, False, False)
        library.set_verdict(ids[1], Verdict.NEW, NOON)  # Undo
        assert said() == (1, False, True)


def test_after_a_restart_the_session_and_the_new_tracks_are_told_as_before(
    client: TestClient, runner: Runner, tmp_path: Path
) -> None:
    client.post("/api/session", json=BATCH)
    assert runner.wait(60)
    before = client.post("/api/session/1/seen").json()

    restarted = Runner(runner.folder, PretendGpu(), JumpingClock())
    restarted.recover()
    assert restarted.wait(60)
    app = create_app(tmp_path / "dist", restarted, PretendGpu())

    after = get(browser(app), "/api/session")
    assert after == before
    assert (after["new_tracks"], after["session"]["seen"]) == (2, True)


def test_a_track_that_is_deleted_stays_in_its_session_as_made_without_a_name(
    client: TestClient, runner: Runner
) -> None:
    client.post("/api/session", json=BATCH)
    assert runner.wait(60)
    before = get(client, "/api/session")["session"]
    first, other = before["tracks"]
    with open_library(runner.folder) as library:
        library.set_not_for_me(first["track"], datetime.now(UTC))
        library.delete(first["track"])

    after = get(client, "/api/session")["session"]

    assert after == before | {"tracks": [first | {"name": None, "is_new": False}, other]}
    assert client.post(f"/api/session/{after['id']}/seen").status_code == 200
    assert client.post("/api/session", json=BATCH).status_code == 201
    assert runner.wait(60)


def test_the_summary_of_a_session_that_runs_cannot_be_left(
    client: TestClient, clock: JumpingClock, runner: Runner
) -> None:
    answers: list[int] = []
    clock.at_wait = lambda: answers.append(client.post("/api/session/1/seen").status_code)

    client.post("/api/session", json=BATCH)
    assert runner.wait(60)

    assert set(answers) == {409}
    assert get(client, "/api/session")["session"]


@pytest.mark.parametrize(
    "wrong",
    [
        {"tracks": []},
        {"limit": 0.04},
        {"highest_price": 0.04},
        {"limit": 5.01},  # as `25` for `0.25`: what a sleeping computer then spends
        {"highest_price": 5.01},
        {"tracks": [TRACK | {"count": 6}]},
        pytest.param({"tracks": [TRACK | {"count": 5}] * 9 + [ONE]}, id="46 tracks"),
        {"tracks": [TRACK | {"tempo": 39}]},
        {"tracks": [TRACK | {"tempo": 181}]},
        {"tracks": [TRACK | {"length": 601}]},
        {"tracks": [TRACK | {"prompt": " "}]},
        {"tracks": [TRACK | {"category": "Polka"}]},
    ],
    ids=str,
)
def test_a_batch_that_cannot_be_made_is_refused_and_nothing_begins(
    client: TestClient, wrong: dict
) -> None:
    assert client.post("/api/session", json=BATCH | wrong).status_code == 422
    assert get(client, "/api/session")["session"] is None


def test_the_greatest_limit_and_the_greatest_batch_that_the_news_name_are_taken(
    client: TestClient, runner: Runner
) -> None:
    most = get(client, "/api/session")["most"]
    fives = [TRACK | {"count": 5}] * (most["tracks"] // 5)
    greatest = {"limit": most["amount"], "highest_price": most["amount"], "tracks": fives}

    begun = client.post("/api/session", json=greatest)

    assert begun.status_code == 201, begun.text
    assert len(begun.json()["session"]["tracks"]) == most["tracks"] == 45
    client.post("/api/session/1/stop")
    assert runner.wait(60)


def test_a_session_is_stopped(client: TestClient, clock: JumpingClock, runner: Runner) -> None:
    def stop() -> bool:
        session = get(client, "/api/session")["session"]
        if session["steps"][-1]["track"] != 1:
            return False
        answer = client.post(f"/api/session/{session['id']}/stop")
        assert (answer.status_code, set(answer.json())) == (200, NEWS)
        return True

    clock.at_wait = stop
    client.post("/api/session", json=BATCH)
    assert runner.wait(60)

    session = get(client, "/api/session")["session"]
    assert (session["state"], session["ending"], session["over"]) == ("released", "stopped", True)
    assert [track["state"] for track in session["tracks"]] == ["not made"] * 2


def test_once_waiting_was_given_up_there_is_nothing_to_sum_up(
    client: TestClient, gpu: Gpu, clock: JumpingClock, runner: Runner
) -> None:
    assert isinstance(gpu, PretendGpu)
    gpu.play(Scenario(tries_without_stock=inf))
    seen: list[dict] = []
    clock.at_wait = lambda: seen.append(get(client, "/api/session")["session"])
    client.post("/api/session", json=BATCH)
    until(lambda: len(seen) > 2)

    given_up = client.post("/api/session/1/stop")

    assert [(session["state"], session["tries"], session["cost"]) for session in seen[:3]] == [
        ("waiting", 1, 0),
        ("waiting", 2, 0),
        ("waiting", 3, 0),
    ]
    assert (given_up.status_code, given_up.json()["session"]) == (200, None)
    assert get(client, "/api/session")["session"] is None
    gpu.play(SCENARIOS[0])
    assert client.post("/api/session", json=BATCH).status_code == 201
    assert runner.wait(60)


def test_why_the_last_try_failed_is_told_when_it_was_not_for_lack_of_stock(
    client: TestClient,
    gpu: Gpu,
    clock: JumpingClock,
    runner: Runner,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    none, refused = NoStock("None is free."), CannotRent("The provider refuses the key.")
    full = sqlite3.OperationalError("database or disk is full")
    answers, really = [none, refused, refused, full, none], gpu.rent
    told: list[str | None] = []

    def rent(*asked: Any) -> Rental:
        if answers:
            raise answers.pop(0)
        return really(*asked)

    monkeypatch.setattr(gpu, "rent", rent)
    clock.at_wait = lambda: told.append(get(client, "/api/session")["session"]["why_none"])
    client.post("/api/session", json=BATCH)
    assert runner.wait(60)

    fault = "Something went wrong in Syntone: database or disk is full."
    assert told[:5] == [None, str(refused), str(refused), fault, None]
    assert set(told[5:]) == {None}
    said = [record.getMessage() for record in caplog.records if record.name == "syntone.runner"]
    assert said == [f"no GPU could be rented: {why}" for why in (refused, fault)]  # each once


class TestWithAGpuThatIsBeingRented:
    @pytest.fixture
    def gpu(self) -> Gpu:
        class Asks(PretendGpu):
            """The provider was asked for one, and has not answered when the release comes."""

            def rent(
                self, highest_price: float, limit: float, report: Callable[[Step, Rental], None]
            ) -> Rental:
                assert self.asked_back.wait(20)
                raise NotRented("No GPU is rented.")

            def release(self, *, lost: bool = False) -> None:
                super().release()
                self.asked_back.set()

            asked_back = Event()

        return Asks()

    def test_given_up_it_has_a_summary_as_one_may_have_been(
        self, client: TestClient, runner: Runner
    ) -> None:
        client.post("/api/session", json=BATCH)
        until(lambda: get(client, "/api/session")["session"]["maybe_rented"])

        client.post("/api/session/1/stop")

        assert runner.wait(60)
        session = get(client, "/api/session")["session"]
        assert (session["ending"], session["over"]) == ("given up", True)
        assert (session["price"], session["maybe_rented"]) == (None, True)


def test_each_try_is_for_the_highest_price_and_the_limit_that_were_confirmed(
    client: TestClient, gpu: Gpu, runner: Runner, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert isinstance(gpu, PretendGpu)
    gpu.play(Scenario(tries_without_stock=2))
    asked, really = [], gpu.rent

    def rent(highest_price: float, limit: float, report: Any) -> Rental:
        asked.append((highest_price, limit))
        return really(highest_price, limit, report)

    monkeypatch.setattr(gpu, "rent", rent)
    client.post("/api/session", json=BATCH | {"highest_price": 0.37, "limit": 0.21})
    assert runner.wait(60)

    assert asked == [(0.37, 0.21)] * 3


def test_a_release_that_cannot_be_written_yet_is_told(
    client: TestClient, runner: Runner, monkeypatch: pytest.MonkeyPatch
) -> None:
    really, there_is_room = Sessions.set_released, Event()

    def full(self: Sessions, *asked: Any) -> None:
        if not there_is_room.is_set():
            raise sqlite3.OperationalError("database or disk is full")
        really(self, *asked)

    monkeypatch.setattr(Sessions, "set_released", full)
    monkeypatch.setattr(runner_module, "NEXT_WRITE", 0.01)
    client.post("/api/session", json=BATCH)

    until(lambda: get(client, "/api/session")["session"]["state"] == "released")
    session = get(client, "/api/session")["session"]
    assert session["clock"] == pytest.approx(390.6)
    assert (session["over"], bool(session["released_at"])) == (False, True)
    there_is_room.set()
    assert runner.wait(60)
    assert get(client, "/api/session")["session"]["clock"] == pytest.approx(390.6)


@pytest.mark.parametrize("write", ["set_released", "set_over"])
def test_a_session_whose_end_cannot_be_written_says_why_until_it_is(
    client: TestClient, runner: Runner, monkeypatch: pytest.MonkeyPatch, write: str
) -> None:
    """Else it would say for ever that it measures what was copied, and nobody would make room."""
    really, there_is_room = getattr(Sessions, write), Event()

    def full(self: Sessions, *asked: Any) -> None:
        if not there_is_room.is_set():
            raise sqlite3.OperationalError("database or disk is full")
        really(self, *asked)

    monkeypatch.setattr(Sessions, write, full)
    monkeypatch.setattr(runner_module, "NEXT_WRITE", 0.01)
    client.post("/api/session", json=BATCH)

    why = (
        "The GPU is released, but the end of the session cannot be written: database or disk is "
        "full. Syntone tries again by itself."
    )
    until(lambda: get(client, "/api/session")["session"]["why_not_over"] == why)
    session = get(client, "/api/session")["session"]
    assert (session["state"], session["over"]) == ("released", False)
    there_is_room.set()
    assert runner.wait(60)
    session = get(client, "/api/session")["session"]
    assert (session["over"], session["why_not_over"]) == (True, None)


def test_only_the_newest_session_can_be_stopped(client: TestClient) -> None:
    assert client.post("/api/session/1/stop").status_code == 409


def test_a_release_that_is_not_confirmed_is_asked_for_again(
    client: TestClient, gpu: Gpu, runner: Runner, clock: JumpingClock
) -> None:
    assert isinstance(gpu, PretendGpu)
    gpu.play(Scenario(unconfirmed_releases=1))
    only_when_asked(runner, clock)
    client.post("/api/session", json=BATCH)
    not_confirmed = NOT_RENTED | {
        "unconfirmed": True,
        "why": "The release of the GPU was not confirmed.",
    }
    until(lambda: get(client, "/api/session")["release"] == not_confirmed)
    session = get(client, "/api/session")["session"]
    assert (session["state"], session["released_at"], session["over"]) == (
        "unconfirmed",
        None,
        False,
    )

    answer = client.post("/api/release")

    assert (answer.status_code, set(answer.json())) == (202, NEWS)
    assert runner.wait(60)
    news = get(client, "/api/session")
    assert news["release"] == NOT_RENTED
    assert news["session"]["state"] == "released"


class TestWithAGpuThatAnEarlierProcessRented:
    @pytest.fixture
    def gpu(self) -> Gpu:
        gpu = PretendGpu(scenario=Scenario(unconfirmed_releases=1), rented_before=True)
        gpu.play(Scenario())  # from the next rental on
        return gpu

    def test_nothing_is_rented_until_its_release_is_confirmed(
        self, client: TestClient, runner: Runner, clock: JumpingClock
    ) -> None:
        only_when_asked(runner, clock)
        runner.recover()
        until(lambda: get(client, "/api/session")["release"]["unconfirmed"])
        assert get(client, "/api/session")["session"] is None

        refused = client.post("/api/session", json=BATCH)
        assert refused.status_code == 409
        assert "not confirmed" in refused.json()["detail"]

        client.post("/api/release")
        until(lambda: get(client, "/api/session")["release"] == NOT_RENTED)
        assert client.post("/api/session", json=BATCH).status_code == 201
        assert runner.wait(60)


def test_once_the_limit_is_spent_the_news_say_that_the_gpu_should_have_stopped_itself(
    client: TestClient, gpu: Gpu, runner: Runner, clock: JumpingClock
) -> None:
    assert isinstance(gpu, PretendGpu)
    clock.hold = lambda: runner.should_have_stopped and not runner.releasing
    gpu.play(Scenario(unconfirmed_releases=20))
    client.post("/api/session", json=BATCH)
    until(lambda: runner.should_have_stopped and not runner.releasing)

    news = get(client, "/api/session")
    assert news["release"] == NOT_RENTED | {
        "unconfirmed": True,
        "why": "The release of the GPU was not confirmed.",
        "should_have_stopped": True,
    }
    assert news["session"]["cost"] == pytest.approx(BATCH["limit"])

    clock.hold = lambda: False
    client.post("/api/release")
    assert runner.wait(60)
    assert get(client, "/api/session")["release"] == NOT_RENTED


def test_while_the_app_quits_nothing_begins(client: TestClient, runner: Runner) -> None:
    runner.quit()

    assert client.post("/api/session", json=BATCH).status_code == 409


def test_in_practice_a_scenario_is_chosen(client: TestClient, gpu: Gpu) -> None:
    asked = get(client, "/api/practice")
    assert [scenario["name"] for scenario in asked["scenarios"]] == [
        scenario.name for scenario in SCENARIOS
    ]
    assert asked["scenarios"][0]["says"]
    assert asked["chosen"] == "A normal run"

    answer = client.put("/api/practice", json={"chosen": "A track fails"})

    assert (answer.status_code, answer.json()["chosen"]) == (200, "A track fails")
    assert get(client, "/api/practice")["chosen"] == "A track fails"
    assert isinstance(gpu, PretendGpu)
    assert gpu.scenario.fails_on == 2
    assert client.put("/api/practice", json={"chosen": "Rain"}).status_code == 422


class TestWithoutAGpu:
    @pytest.fixture
    def gpu(self, tmp_path: Path) -> Gpu:
        return RunPodGpu("", tmp_path, may_rent=True)

    def test_there_are_no_offers_and_the_page_can_say_why(self, client: TestClient) -> None:
        assert get(client, "/api/offers") == {"offers": [], "why_none": NO_KEY}

    def test_there_is_no_practice(self, client: TestClient) -> None:
        assert get(client, "/api/session")["practice"] is False
        assert client.get("/api/practice").status_code == 404

    def test_a_gpu_that_an_earlier_start_left_cannot_be_released_and_the_page_can_say_why(
        self, client: TestClient, runner: Runner, tmp_path: Path, clock: JumpingClock
    ) -> None:
        """The key was in `.env` when it was rented, and is not any more."""
        (tmp_path / ".gpunit").mkdir()
        (tmp_path / ".gpunit/pod").write_text("{}")
        only_when_asked(runner, clock)
        runner.recover()

        for _ in range(2):  # and Release again says the same
            until(lambda: not get(client, "/api/session")["release"]["asking"])
            release = get(client, "/api/session")["release"]
            assert release == NOT_RENTED | {
                "unconfirmed": True,
                "why": f"A GPU may still cost money, and is not released. {NO_KEY}",
            }
            client.post("/api/release")
