"""A session runs by itself on the pretend GPU, and the database has each step of it."""

import re
from collections.abc import Callable
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from math import floor
from pathlib import Path
from typing import Any

import pytest

from batches import BATCH, GLASS, LANTERN
from clocks import JumpingClock
from session_scenarios import NewGpu, SessionScenarios, stored
from syntone.clock import Clock
from syntone.gpu import Gpu, GpuFailed, NotRented, Order, pretend
from syntone.gpu.pretend import PRACTICE, PretendGpu, Scenario
from syntone.library import make_library, open_library
from syntone.runner import Runner
from syntone.session import SessionRunning

type NewRunner = Callable[[Clock], Runner]


@pytest.fixture
def new_runner(tmp_path: Path) -> NewRunner:
    make_library(tmp_path).close()
    return lambda clock: Runner(tmp_path, PretendGpu(takes=PRACTICE, clock=clock), clock)


def run(runner: Runner) -> None:
    runner.start(BATCH)
    assert runner.wait(60)


class TestOnThePretendGpu(SessionScenarios):
    @pytest.fixture
    def new_gpu(self) -> NewGpu:
        def new_gpu(clock: JumpingClock, *, rented_before: bool = False, **plays: Any) -> Gpu:
            beforehand = plays["unconfirmed_releases"] if rented_before else 0
            gpu = PretendGpu(
                clock=clock, rented_before=rented_before, unconfirmed_releases=beforehand
            )
            gpu.play(Scenario(takes=PRACTICE, **plays))
            return gpu

        return new_gpu


@pytest.mark.usefixtures("measured_at_once")
def test_a_session_goes_through_its_steps_in_order_and_ends_released(
    new_runner: NewRunner, tmp_path: Path
) -> None:
    before = datetime.now(UTC).replace(microsecond=0)
    run(new_runner(JumpingClock()))

    session = stored(tmp_path)
    assert [
        (step.name, step.track, round(step.started, 1), round(step.ended or 0, 1))
        for step in session.steps
    ] == [
        ("waiting", None, 0, 0),
        ("starting", None, 0, 300),
        ("loading", None, 300, 360),
        ("making", 1, 360, 362.8),
        ("copying", 1, 362.8, 372.8),
        ("making", 2, 372.8, 375.6),
        ("copying", 2, 375.6, 385.6),
        ("making", 3, 385.6, 388.4),
        ("copying", 3, 388.4, 398.4),
        ("releasing", None, 398.4, 403.4),
    ]
    assert (session.limit, session.highest_price) == (0.25, 0.30)
    assert (session.gpu, session.price) == ("Pretend GPU", 0.25)
    assert (session.state, session.ending, session.why) == ("released", "done", None)
    assert session.released_at and session.ended_at
    assert before <= session.started_at <= session.released_at <= session.ended_at
    # The GPU costs money from when it starts until its release is confirmed.
    assert session.clock() == pytest.approx(403.4)
    assert session.cost() == pytest.approx(0.25 * 403.4 / 3600)


def test_its_tracks_are_in_the_library_measured_and_named(
    new_runner: NewRunner, tmp_path: Path
) -> None:
    run(new_runner(JumpingClock()))

    session = stored(tmp_path)
    assert [track.state for track in session.tracks] == ["made"] * 3
    assert [track.asked for track in session.tracks] == [GLASS, GLASS, LANTERN]
    assert len({track.seed for track in session.tracks}) == 3
    with open_library(tmp_path) as library:
        assert len(library.tracks()) == 3
        for number, made in enumerate(session.tracks, start=1):
            assert made.track
            track = library.track(made.track)
            id = rf"\d{{8}}-\d{{6}}-{made.asked.category.lower()}-{number}"
            assert re.fullmatch(id, track.id)
            (began,) = [s.started for s in session.steps if (s.name, s.track) == ("making", number)]
            assert track.made_at == session.started_at + timedelta(seconds=floor(began))
            assert track.given_name
            assert (track.preset, track.prompt) == (made.asked.preset, made.asked.prompt)
            assert (track.category, track.mood) == (made.asked.category, made.asked.mood)
            assert (track.asked_tempo, track.asked_length) == (made.asked.tempo, 10)
            assert (track.seed, track.model, track.heard) == (made.seed, "synthesised", False)
            assert track.measured
            assert track.measured.tempo == pytest.approx(made.asked.tempo, rel=0.01)
            assert library.audio(track.id).is_file()


@pytest.mark.usefixtures("measured_at_once")
def test_on_a_quick_clock_a_track_has_the_time_of_day_it_was_made(
    new_runner: NewRunner, tmp_path: Path
) -> None:
    before = datetime.now(UTC).replace(microsecond=0)
    run(new_runner(Clock(speed=1000)))  # so the making of the last one begins after 385 of these

    with open_library(tmp_path) as library:
        made = [track.made_at for track in library.tracks()]
    assert len(made) == 3
    assert all(before <= at <= datetime.now(UTC) for at in made)


@pytest.mark.usefixtures("measured_at_once")
def test_each_step_is_in_the_database_while_it_runs(new_runner: NewRunner, tmp_path: Path) -> None:
    seen: list[tuple] = []

    def look() -> None:
        session = stored(tmp_path)
        step = session.steps[-1]
        assert step.ended is None
        on = [track.state for track in session.tracks if track.number == step.track]
        seen.append((session.state, step.name, on, round(runner.clock(session), 1)))
        assert session.ended_at is None

    runner = new_runner(JumpingClock(at_wait=look))
    run(runner)

    assert seen[:5] == [
        ("running", "starting", [], 0),
        ("running", "loading", [], 300),
        ("running", "making", ["making"], 360),
        ("running", "copying", ["copying"], 362.8),
        ("running", "making", ["making"], 372.8),
    ]
    assert seen[-1] == ("running", "releasing", [], 398.4)


@pytest.mark.usefixtures("measured_at_once")
def test_there_is_one_session_at_a_time(new_runner: NewRunner, tmp_path: Path) -> None:
    refused: list[bool] = []

    def another() -> None:
        with pytest.raises(SessionRunning):
            runner.start(BATCH)
        refused.append(True)

    runner = new_runner(JumpingClock(at_wait=another))
    run(runner)
    assert refused
    first = stored(tmp_path)

    runner = new_runner(JumpingClock())
    run(runner)
    assert stored(tmp_path).id == first.id + 1


@pytest.mark.usefixtures("measured_at_once")
def test_the_gpu_is_released_when_a_track_fails_and_what_was_made_is_kept(tmp_path: Path) -> None:
    class Breaks(PretendGpu):
        def make(self, order: Order) -> None:
            if order.prompt == LANTERN.prompt:
                raise GpuFailed("The model ran out of memory.")
            super().make(order)

    make_library(tmp_path).close()
    gpu = Breaks()
    run(Runner(tmp_path, gpu, JumpingClock()))

    session = stored(tmp_path)
    assert (session.state, session.ending) == ("released", "failed")
    assert session.why == "The model ran out of memory."
    assert [track.state for track in session.tracks] == ["made", "made", "failed"]
    with pytest.raises(NotRented):
        gpu.make(Order(id="x", prompt="", tempo=120, length=1, seed=1))


def test_a_track_that_cannot_be_measured_has_failed_and_the_others_are_made(tmp_path: Path) -> None:
    class CopiesNoise(PretendGpu):
        def copy(self, id: str, to: Path) -> None:
            super().copy(id, to)
            if id.endswith("-2"):
                to.write_text("no audio")

    make_library(tmp_path).close()
    run(Runner(tmp_path, CopiesNoise(), JumpingClock()))

    session = stored(tmp_path)
    assert (session.state, session.ending) == ("released", "done")
    assert session.why == "Track 2 could not be measured."
    assert session.ended_at
    assert [track.state for track in session.tracks] == ["made", "failed", "made"]
    with open_library(tmp_path) as library:
        assert len(library.tracks()) == 2


@pytest.mark.usefixtures("measured_at_once")
@pytest.mark.parametrize(("limit", "ending"), [(0.07, "done"), (0.06, "limit")])
def test_the_limit_that_the_page_wants_is_enough_and_a_cent_less_is_not(
    new_runner: NewRunner,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    limit: float,
    ending: str,
) -> None:
    """The page counts what the runner needs, in web/src/make/estimate.ts. Its test has this
    batch."""
    monkeypatch.setattr(pretend, "_synthesised", lambda order: b"")  # that takes seconds
    runner = new_runner(JumpingClock())
    long = replace(GLASS, length=300)
    runner.start(replace(BATCH, limit=limit, tracks=(long,) * 6))
    assert runner.wait(60)

    assert stored(tmp_path).ending == ending
