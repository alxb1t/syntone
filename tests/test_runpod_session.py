"""Make runs its whole session on the code for the real GPU, against the fake RunPod."""

from collections.abc import Iterator
from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest

from batches import BATCH, GLASS
from clocks import JumpingClock
from fake_runpod import KEY, FakeRunPod
from on_the_clock import OnTheClock
from session_scenarios import NewGpu, SessionScenarios, states, stored, until
from syntone import runner as runner_module
from syntone.gpu import Gpu
from syntone.gpu.runpod import IMAGE, RunPodGpu
from syntone.library import make_library
from syntone.runner import RELEASES_WHEN_QUITTING, Runner
from syntone.session import StepName


class TestOnTheRealGpu(SessionScenarios):
    @pytest.fixture
    def new_gpu(self, runpod: FakeRunPod, folder: Path) -> Iterator[NewGpu]:
        def new_gpu(clock: JumpingClock, *, rented_before: bool = False, **plays: Any) -> Gpu:
            assert bool(runpod.pods) == rented_before
            return OnTheClock(runpod, folder, clock, **plays)

        yield new_gpu
        runpod.faults.unconfirmed_releases = 0
        RunPodGpu(KEY, folder, api=runpod.url).release()
        assert not runpod.pods


def test_a_gpu_that_nobody_knows_of_ends_the_session_and_is_given_back(
    runpod: FakeRunPod, folder: Path, tmp_path: Path
) -> None:
    """None was rented for this session, but one has cost money: what it cost is not known."""
    make_library(folder).close()
    runpod.leave_behind(tmp_path, IMAGE)
    clock = JumpingClock()
    runner = Runner(folder, OnTheClock(runpod, folder, clock), clock)

    runner.start(BATCH)
    assert runner.wait(60)

    session = stored(folder)
    assert (session.state, session.ending) == ("released", "failed")
    assert session.why and session.why.startswith("A GPU is still rented that this music folder")
    assert (session.price, session.maybe_rented) == (None, True)
    assert len(runpod.created) == 1
    assert not runpod.pods


@pytest.mark.parametrize(
    ("secret", "why"),
    [
        ("another", "The GPU refuses what Syntone asks of it: the secret of this rental"),
        ("", "The GPU failed: the program on it has ended: SYNTONE_SECRET is not set"),
    ],
    ids=["another", "none"],
)
def test_a_gpu_that_has_not_the_secret_ends_the_session_and_is_given_back(
    runpod: FakeRunPod, folder: Path, monkeypatch: pytest.MonkeyPatch, secret: str, why: str
) -> None:
    monkeypatch.setattr("syntone.gpu.runpod.LOOKING", 0.2)
    make_library(folder).close()
    runpod.faults.secret = secret
    clock = JumpingClock()
    runner = Runner(folder, OnTheClock(runpod, folder, clock), clock)

    runner.start(BATCH)
    assert runner.wait(60)

    session = stored(folder)
    assert (session.state, session.ending) == ("released", "failed")
    assert session.why and session.why.startswith(why)
    assert len(runpod.created) == 1
    assert not runpod.pods


@pytest.mark.usefixtures("measured_at_once")
@pytest.mark.parametrize(("limit", "ending"), [(0.15, "done"), (0.14, "limit")])
def test_the_limit_that_the_page_wants_is_enough_and_a_cent_less_is_not(
    runpod: FakeRunPod, folder: Path, limit: float, ending: str
) -> None:
    """The page counts what a session on the dearest GPU needs, in web/src/make/estimate.ts. Its
    test has this batch."""
    make_library(folder).close()
    clock = JumpingClock()
    runner = Runner(folder, OnTheClock(runpod, folder, clock), clock)
    long = replace(GLASS, length=300)

    runner.start(replace(BATCH, limit=limit, tracks=(long,) * 6))
    assert runner.wait(60)

    assert stored(folder).ending == ending
    assert not runpod.pods


@pytest.mark.usefixtures("measured_at_once")
@pytest.mark.parametrize("quits", [False, True], ids=["goes on", "quits"])
def test_with_the_music_folder_gone_a_release_that_runpod_refuses_is_not_taken_for_confirmed(
    runpod: FakeRunPod, folder: Path, monkeypatch: pytest.MonkeyPatch, quits: bool
) -> None:
    """The folder alone says to other processes that a GPU is rented. This one knows it."""
    monkeypatch.setattr(runner_module, "NEXT_WRITE", 0.01)
    make_library(folder).close()
    moved = folder.with_name(f"{folder.name} moved")
    told: list[tuple[bool, bool]] = []  # whether a release is not confirmed, and a GPU is there

    def look() -> None:
        told.append((runner.unconfirmed, bool(runpod.pods)))
        if moved.exists() or stored(folder).steps[-1].name != StepName.MAKING:
            return
        folder.rename(moved)
        runpod.faults.unconfirmed_releases = 100 if quits else 4
        runner.quit() if quits else runner.stop(1)

    clock = JumpingClock(look)
    runner = Runner(folder, OnTheClock(runpod, folder, clock), clock)
    runner.start(BATCH)

    if quits:
        assert runner.given_back(60)
        assert runpod.deletes >= RELEASES_WHEN_QUITTING
        assert (runner.unconfirmed, bool(runpod.pods)) == (True, True)
        runpod.faults.unconfirmed_releases = 0
        moved.rename(folder)
        runner = Runner(folder, OnTheClock(runpod, folder, clock), clock)
        runner.recover()
    else:
        until(lambda: moved.exists() and runner.known(stored(moved)).state == "released")
        assert runpod.deletes == 5
        assert (True, True) in told
        assert (True, False) not in told
        assert not folder.exists()
        moved.rename(folder)
    assert runner.wait(60)

    assert not runner.unconfirmed
    assert not runpod.pods
    assert stored(folder).state == "released"


@pytest.mark.usefixtures("measured_at_once")
@pytest.mark.parametrize("part", ["", "library"], ids=["all", "tracks"])
def test_with_the_library_gone_the_gpu_is_released_at_the_first_track_that_is_not_copied(
    runpod: FakeRunPod, folder: Path, monkeypatch: pytest.MonkeyPatch, part: str
) -> None:
    monkeypatch.setattr(runner_module, "NEXT_WRITE", 0.01)
    make_library(folder).close()
    gone, moved = folder / part, folder.with_name(f"{folder.name} moved")

    def look() -> None:
        if not moved.exists() and stored(folder).steps[-1].name == StepName.COPYING:
            gone.rename(moved)

    clock = JumpingClock(look)
    runner = Runner(folder, OnTheClock(runpod, folder, clock), clock)
    runner.start(BATCH)
    until(lambda: moved.exists() and runner.known(stored(folder if part else moved)).released_at)

    assert not runpod.pods
    assert not runner.unconfirmed
    assert not gone.exists()
    moved.rename(gone)
    assert runner.wait(60)
    session = stored(folder)
    assert (session.state, session.ending) == ("released", "failed")
    assert session.why and " is not there. " in session.why
    assert [step.track for step in session.steps if step.name == StepName.MAKING] == [1]
    assert states(session) == ["failed", "not made", "not made"]
