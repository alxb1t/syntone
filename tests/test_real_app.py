"""The app as `make start` starts it, a process of its own, with the code for the real GPU: against
the fake RunPod."""

import os
import shutil
import signal
import time
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import httpx2
import pytest

from fake_runpod import KEY, FakeRunPod
from other_process import helper_of
from servers import FAKED, RENTING, App, apps
from session_scenarios import stored, until
from syntone.gpu.runpod import NO_KEY, SWITCHED_OFF, RunPodGpu
from syntone.gpu.runpod.prices import GPUS
from test_runpod_key import everything_in

type Start = Callable[..., App]

# A change of the server: it tries a release again after a moment, and not after 5 seconds and more.
SOON_AGAIN = """
from syntone import runner
runner.NEXT_RELEASE = runner.LONGEST_PAUSE = 0.05
"""

TRACK = {
    "preset": None,
    "prompt": "soft kick",
    "category": "Electronic",
    "mood": "Steady",
    "tempo": 120,
    "length": 10,
    "count": 1,
}
BATCH = {"limit": 0.25, "highest_price": 0.3, "tracks": [TRACK]}


@pytest.fixture
def folder(tmp_path: Path) -> Path:
    return tmp_path / "music"


@pytest.fixture
def start(runpod: FakeRunPod, folder: Path, tmp_path: Path) -> Iterator[Start]:
    """With this in `.env`, and with a change of the server. No GPU outlives the test."""
    with apps(tmp_path) as start:
        yield lambda in_file, change="": start(FAKED.format(runpod.url) + change, in_file)
    runpod.faults.unconfirmed_releases = 0
    RunPodGpu(KEY, folder, api=runpod.url).release()


@pytest.mark.parametrize(
    ("in_file", "why"),
    [
        ({"RUNPOD_API_KEY": KEY}, SWITCHED_OFF),
        ({"SYNTONE_RENT": "1"}, NO_KEY),
        ({}, SWITCHED_OFF),
    ],
    ids=["no switch", "no key", "neither"],
)
def test_without_the_switch_or_the_key_nothing_can_be_rented_and_make_says_why(
    runpod: FakeRunPod, start: Start, in_file: dict[str, str], why: str
) -> None:
    app = start(in_file)
    assert httpx2.get(f"{app.address}/api/offers").json() == {"offers": [], "why_none": why}

    app.post("/api/session", **BATCH)  # which the page does not do then

    until(lambda: app.session()["over"])
    session = app.session()
    assert (session["ending"], session["why"]) == ("failed", why)
    assert (session["gpu"], session["maybe_rented"], session["cost"]) == (None, False, 0)
    assert not runpod.heard


def test_a_request_that_runpod_refuses_ends_the_session_with_its_words_and_is_not_made_again(
    runpod: FakeRunPod, start: Start
) -> None:
    """It is not shown as GPUs that are taken, and asked for every 30 seconds without an end."""
    app = start(RENTING)
    runpod.faults.refuses = "Your available balance is too low"

    app.post("/api/session", **BATCH)

    until(lambda: app.session()["over"])
    session = app.session()
    assert (session["ending"], session["tries"]) == ("failed", 0)
    assert session["why"] == (
        f"No GPU can be rented: RunPod refused the request for the {GPUS[0]}, which its prices "
        "call free: Bad Request: Your available balance is too low."
    )
    assert (session["gpu"], session["maybe_rented"], session["cost"]) == (None, False, 0)
    assert len([call for call in runpod.heard if call.startswith("POST")]) == 3
    assert not runpod.created


def test_a_request_that_runpod_refuses_in_words_that_are_not_known_waits_and_shows_them(
    runpod: FakeRunPod, start: Start
) -> None:
    app = start(RENTING)
    runpod.faults.refuses = "Come back later"
    app.post("/api/session", **BATCH)
    until(lambda: app.session() and app.session()["tries"])

    session = app.session()
    assert (session["state"], session["ending"], session["cost"]) == ("waiting", None, 0)
    assert session["why_none"] == (
        f"RunPod refused the request for the {GPUS[0]}, which its prices call free: Bad Request: "
        "Come back later."
    )
    app.post(f"/api/session/{session['id']}/stop")  # Give up
    until(lambda: not app.session())
    assert not runpod.created


@pytest.mark.parametrize("number", [signal.SIGINT, signal.SIGTERM])
def test_quitting_mid_batch_leaves_no_gpu_and_the_next_start_says_how_many_were_made(
    runpod: FakeRunPod, start: Start, folder: Path, number: int
) -> None:
    app = start(RENTING)
    long = TRACK | {"prompt": "takes a minute", "count": 2}
    app.post("/api/session", **BATCH | {"tracks": [TRACK, long]})
    until(lambda: runpod.created and runpod.busy)
    assert runpod.pods

    app.signal(number)

    said = app.ended()
    assert not runpod.pods
    assert "Releasing the GPU" in said
    assert "not confirmed" not in said
    assert "Traceback" not in said
    assert (stored(folder).state, stored(folder).ending) == ("released", "quit")

    app = start(RENTING)
    until(lambda: app.session()["over"])
    session = app.session()
    assert (session["state"], session["ending"], session["why"]) == ("released", "quit", None)
    assert [track["state"] for track in session["tracks"]] == ["made", "not made", "not made"]
    assert len(runpod.created) == 1


def test_after_a_crash_mid_batch_the_next_start_finds_no_gpu_and_says_how_many_were_made(
    runpod: FakeRunPod, start: Start, folder: Path
) -> None:
    app = start(RENTING)
    long = TRACK | {"prompt": "takes a minute"}
    app.post("/api/session", **BATCH | {"tracks": [TRACK, long]})
    until(lambda: runpod.created and runpod.busy)

    app.signal(signal.SIGKILL)

    app.ended()
    assert stored(folder).state == "running"
    app = start(RENTING)
    until(lambda: app.session()["over"])
    assert not runpod.pods
    session = app.session()
    assert (session["state"], session["ending"]) == ("released", "quit")
    assert "The cost is the most it can have been." in session["why"]
    assert [track["state"] for track in session["tracks"]] == ["made", "not made"]


def test_a_release_that_runpod_does_not_confirm_is_said_with_the_reason_and_tried_again_by_itself(
    runpod: FakeRunPod, start: Start
) -> None:
    """Nobody presses Release again."""
    app = start(RENTING, SOON_AGAIN)
    runpod.faults.unconfirmed_releases = 1_000_000
    app.post("/api/session", **BATCH)
    until(lambda: app.release()["why"])
    why = "The GPU is not released: RunPod answered 500."
    assert app.release() | {"asking": False} == {
        "unconfirmed": True,
        "asking": False,
        "why": why,
        "should_have_stopped": False,
    }
    tries = runpod.deletes
    until(lambda: runpod.deletes >= tries + 3)
    assert runpod.pods
    assert app.session()["state"] == "unconfirmed"

    runpod.faults.unconfirmed_releases = 0

    until(lambda: app.session()["over"])
    assert not runpod.pods
    assert (app.session()["state"], app.session()["ending"]) == ("released", "done")
    assert app.release() == {
        "unconfirmed": False,
        "asking": False,
        "why": None,
        "should_have_stopped": False,
    }
    app.signal(signal.SIGTERM)
    assert app.ended().count(f"the release is not confirmed: {why}") == 1


def test_after_an_end_that_left_nothing_of_the_rental_but_its_session_runpod_is_asked_first(
    runpod: FakeRunPod, start: Start, folder: Path
) -> None:
    """The computer was switched off with a GPU rented, and gpunit's files had not reached the
    disk. Nothing is said to be released until RunPod has listed what is rented."""
    app = start(RENTING)
    app.post("/api/session", **BATCH | {"tracks": [TRACK | {"prompt": "takes a minute"}]})
    until(lambda: runpod.created and runpod.busy)
    helper = helper_of(folder)
    os.kill(helper, signal.SIGSTOP)  # so that it does not release the GPU when the server is gone
    app.signal(signal.SIGKILL)
    app.ended()
    os.kill(helper, signal.SIGKILL)
    shutil.rmtree(folder / ".gpunit")
    assert stored(folder).state == "running"

    runpod.faults.unread_lists = 1_000_000
    app = start(RENTING, SOON_AGAIN)
    until(lambda: app.release()["why"])
    assert app.release()["why"] == "The GPU is not released: RunPod answered 500."
    assert (app.session()["state"], app.session()["released_at"]) == ("unconfirmed", None)
    assert runpod.pods

    runpod.faults.unread_lists = 0

    until(lambda: app.session()["over"])
    assert not runpod.pods
    assert (app.session()["state"], app.session()["ending"]) == ("released", "quit")
    assert len(runpod.created) == 1


def test_the_key_is_in_no_answer_of_the_server_not_in_the_database_and_in_no_output(
    runpod: FakeRunPod, start: Start, folder: Path
) -> None:
    app = start(RENTING)
    answers: list[str] = []

    def ask(method: str, address: str, body: object = None) -> Any:
        answer = httpx2.request(method, app.address + address, json=body)
        answers.append(f"{answer.headers} {answer.text}")
        return answer.json() if answer.text.startswith("{") else None

    def whole_session() -> dict:
        ask("POST", "/api/session", BATCH)
        end = time.monotonic() + 60
        while not (news := ask("GET", "/api/session"))["session"]["over"]:
            assert time.monotonic() < end
            if news["release"]["unconfirmed"]:
                ask("POST", "/api/release")
            time.sleep(0.05)
        ask("POST", f"/api/session/{news['session']['id']}/seen")
        return news["session"]

    offers = ask("GET", "/api/offers")["offers"]
    assert len(offers) == len(GPUS)
    runpod.faults.unread_lists = 1
    assert "Try again later" in whole_session()["why"]
    runpod.faults.model_breaks = "there is no GPU here"
    runpod.faults.unconfirmed_releases = 1
    assert whole_session()["why"] == "The model failed: there is no GPU here."
    runpod.faults.model_breaks = ""
    made = whole_session()
    assert (made["ending"], made["tracks"][0]["state"]) == ("done", "made")
    for address in ("/", "/make", "/api/presets", "/api/library", "/api/practice", "/.env"):
        ask("GET", address)
    ask("POST", "/api/session", {"limit": "none"})
    app.signal(signal.SIGTERM)
    said = app.ended()

    assert "unconfirmed" in " ".join(answers)
    files = everything_in(folder)
    assert "syntone.db" in files
    assert ".gpunit/log" in files
    for place in (*answers, said, files):
        assert KEY not in place
