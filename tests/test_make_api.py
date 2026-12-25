"""What the page Make asks of the server: the presets, the price, and the session that runs."""

from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from clocks import JumpingClock
from syntone.gpu import Gpu
from syntone.gpu.nothing import NoGpu
from syntone.gpu.pretend import PRACTICE, PretendGpu
from syntone.library import open_library
from syntone.runner import Runner
from syntone.server import create_app

TRACK = {
    "preset": "Glass grid",
    "prompt": "soft steady kick",
    "category": "Electronic",
    "mood": "Steady",
    "tempo": 120,
    "length": 10,
    "count": 2,
}
BATCH = {"limit": 0.25, "highest_price": 0.3, "tracks": [TRACK]}


@pytest.fixture
def clock() -> JumpingClock:
    return JumpingClock()


@pytest.fixture
def gpu(clock: JumpingClock) -> Gpu:
    return PretendGpu(takes=PRACTICE, clock=clock)


@pytest.fixture
def runner(tmp_path: Path, gpu: Gpu, clock: JumpingClock) -> Runner:
    open_library(tmp_path).close()
    return Runner(tmp_path, gpu, clock)


@pytest.fixture
def client(tmp_path: Path, runner: Runner) -> TestClient:
    built = tmp_path / "dist"
    (built / "assets").mkdir(parents=True)
    return TestClient(create_app(built, runner, practice=True), base_url="http://127.0.0.1:8787")


def get(client: TestClient, address: str) -> Any:
    answer = client.get(address)
    assert answer.status_code == 200, answer.text
    return answer.json()


def test_the_presets_are_those_of_the_library(client: TestClient) -> None:
    presets = get(client, "/api/presets")

    assert len(presets) == 9
    assert presets[1]["name"] == "Glass grid"
    assert set(presets[1]) == {"name", "prompt", "category", "mood", "tempo", "length"}


def test_the_offers_have_price_and_stock(client: TestClient) -> None:
    assert get(client, "/api/offers") == {
        "offers": [{"gpu": "Pretend GPU", "price": 0.25, "in_stock": True}],
        "why_none": None,
    }


def test_before_the_first_session_there_is_none(client: TestClient) -> None:
    assert get(client, "/api/session") == {"practice": True, "session": None}


def test_a_batch_that_was_confirmed_is_made(client: TestClient, runner: Runner) -> None:
    begun = client.post("/api/session", json=BATCH)
    assert begun.status_code == 201, begun.text
    assert begun.json()["session"]["limit"] == 0.25

    assert runner.wait(60)
    session = get(client, "/api/session")["session"]
    assert (session["state"], session["ending"], session["over"]) == ("released", "done", True)
    assert (session["gpu"], session["price"]) == ("Pretend GPU", 0.25)
    assert session["clock"] == 319
    assert session["cost"] == pytest.approx(0.25 * 319 / 3600)
    assert session["steps"][3] == {"name": "making", "track": 1, "started": 300, "ended": 302}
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
    assert (loading["clock"], loading["over"]) == (120, False)
    assert loading["cost"] == pytest.approx(0.25 * 120 / 3600)
    assert [track["name"] for track in loading["tracks"]] == [None, None]


def test_another_batch_is_refused_while_one_is_made(
    client: TestClient, clock: JumpingClock, runner: Runner
) -> None:
    answers: list[int] = []
    clock.at_wait = lambda: answers.append(client.post("/api/session", json=BATCH).status_code)

    client.post("/api/session", json=BATCH)
    assert runner.wait(60)

    assert set(answers) == {409}


def test_once_its_summary_was_left_a_session_is_gone(client: TestClient, runner: Runner) -> None:
    client.post("/api/session", json=BATCH)
    assert runner.wait(60)
    id = get(client, "/api/session")["session"]["id"]

    assert client.post(f"/api/session/{id}/seen").status_code == 204

    assert get(client, "/api/session")["session"] is None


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
        {"limit": 0},
        {"highest_price": -1},
        {"tracks": [TRACK | {"count": 6}]},
        {"tracks": [TRACK | {"tempo": 0}]},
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


class TestWithoutAGpu:
    @pytest.fixture
    def gpu(self) -> Gpu:
        return NoGpu("There is no key.")

    def test_there_are_no_offers_and_the_page_can_say_why(self, client: TestClient) -> None:
        assert get(client, "/api/offers") == {"offers": [], "why_none": "There is no key."}
