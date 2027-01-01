"""Every way a session can go, as the runner has to bring it to an end on each GPU behind
`syntone.gpu`. The tests of one are a subclass with `new_gpu`, as with `gpu_contract.py`."""

from collections.abc import Callable
from math import inf
from pathlib import Path
from time import monotonic, sleep
from typing import Protocol

import pytest

from batches import BATCH
from clocks import JumpingClock
from gpu_contract import will_last
from syntone.gpu import Gpu, NotRented, Order
from syntone.library import open_library
from syntone.runner import RELEASE_TAKES, Runner
from syntone.session import Session, StepName, open_sessions


class NewGpu(Protocol):
    """Makes a GPU whose actions take their time on `clock`. Its releases take some, too."""

    def __call__(
        self,
        clock: JumpingClock,
        *,
        tries_without_stock: float = 0,
        fails_on: int | None = None,
        stalls_on: int | None = None,
        unconfirmed_releases: int = 0,
        rented_before: bool = False,
    ) -> Gpu:
        """`fails_on`, `stalls_on`: the track, from 1, that breaks it or is never done."""
        ...


def stored(folder: Path) -> Session:
    """The newest session, read as another process would."""
    with open_sessions(folder) as sessions:
        session = sessions.newest()
    assert session
    return session


def states(session: Session) -> list[str]:
    return [track.state for track in session.tracks]


def only_when_asked(runner: Runner, clock: JumpingClock) -> None:
    """From now on a release that was not confirmed is tried again only when it is asked for: the
    pause after it does not end by itself. So a test can look at what is there meanwhile."""
    clock.at_wait = lambda: runner.unconfirmed and not runner.releasing


def nothing_is_rented(gpu: Gpu) -> bool:
    try:
        gpu.make(Order(id="20260301-090000-electronic", prompt="", tempo=120, length=1, seed=1))
    except NotRented:
        return True
    return False


@pytest.mark.usefixtures("measured_at_once")
class SessionScenarios:
    @pytest.fixture
    def new_gpu(self) -> NewGpu:
        raise NotImplementedError

    @pytest.fixture
    def folder(self, tmp_path: Path) -> Path:
        open_library(tmp_path).close()
        return tmp_path

    @pytest.fixture
    def clock(self) -> JumpingClock:
        return JumpingClock()

    def during(
        self, step: StepName, track: int | None, folder: Path, act: Callable[[], object]
    ) -> Callable[[], bool]:
        """For `at_wait`: does it once, when the session is in this step. It ends what waits."""
        done: list[bool] = []

        def at_wait() -> bool:
            if done or (stored(folder).steps[-1].name, stored(folder).steps[-1].track) != (
                step,
                track,
            ):
                return False
            done.append(True)
            act()
            return True

        return at_wait

    def test_a_normal_run_makes_every_track(
        self, new_gpu: NewGpu, folder: Path, clock: JumpingClock
    ) -> None:
        gpu = new_gpu(clock)
        runner = Runner(folder, gpu, clock)
        runner.start(BATCH)
        assert runner.wait(60)

        session = stored(folder)
        assert (session.state, session.ending, session.why) == ("released", "done", None)
        assert (session.tries, states(session)) == (0, ["made"] * 3)
        assert session.ended_at
        assert nothing_is_rented(gpu)

    def test_without_stock_it_tries_every_30_seconds_until_there_is_a_gpu(
        self, new_gpu: NewGpu, folder: Path, clock: JumpingClock
    ) -> None:
        waiting: list[tuple] = []

        def look() -> None:
            session = stored(folder)
            if session.steps[-1].name == StepName.WAITING:
                now = runner.clock(session)
                waiting.append((session.state, session.tries, now, session.cost(now)))

        clock.at_wait = look
        runner = Runner(folder, new_gpu(clock, tries_without_stock=3), clock)
        runner.start(BATCH)
        assert runner.wait(60)

        assert waiting == [("waiting", 1, 0, 0), ("waiting", 2, 30, 0), ("waiting", 3, 60, 0)]
        session = stored(folder)
        assert (session.state, session.ending, session.tries) == ("released", "done", 3)
        assert (session.steps[0].ended, session.rented_at) == (90, 90)
        assert session.price
        assert session.cost() == pytest.approx((session.clock() - 90) / 3600 * session.price)

    def test_giving_up_leaves_no_rental(
        self, new_gpu: NewGpu, folder: Path, clock: JumpingClock
    ) -> None:
        gpu = new_gpu(clock, tries_without_stock=inf)
        runner = Runner(folder, gpu, clock)

        def give_up_on_the_third_try() -> bool:
            if stored(folder).tries < 3:
                return False
            runner.stop(stored(folder).id)
            return True

        clock.at_wait = give_up_on_the_third_try
        runner.start(BATCH)
        assert runner.wait(60)

        session = stored(folder)
        assert (session.state, session.ending, session.tries) == ("released", "given up", 3)
        assert (session.gpu, session.cost(), session.clock()) == (None, 0, 60)
        assert [step.name for step in session.steps] == ["waiting"]
        assert states(session) == ["not made"] * 3
        assert session.ended_at
        assert nothing_is_rented(gpu)

    def test_a_track_that_fails_ends_it_and_what_was_made_is_kept(
        self, new_gpu: NewGpu, folder: Path, clock: JumpingClock
    ) -> None:
        gpu = new_gpu(clock, fails_on=2)
        runner = Runner(folder, gpu, clock)
        runner.start(BATCH)
        assert runner.wait(60)

        session = stored(folder)
        assert (session.state, session.ending) == ("released", "failed")
        assert session.why and session.why.endswith(".")
        assert states(session) == ["made", "failed", "not made"]
        assert session.steps[-1].name == StepName.RELEASING
        assert nothing_is_rented(gpu)

    def test_stop_now_ends_the_track_that_is_made_and_keeps_the_others(
        self, new_gpu: NewGpu, folder: Path, clock: JumpingClock
    ) -> None:
        gpu = new_gpu(clock)
        runner = Runner(folder, gpu, clock)

        def stop() -> None:
            runner.stop(stored(folder).id)
            runner.stop(stored(folder).id)  # a second press changes nothing

        clock.at_wait = self.during(StepName.MAKING, 2, folder, stop)
        id = runner.start(BATCH).id
        assert runner.wait(60)

        session = stored(folder)
        assert (session.state, session.ending, session.why) == ("released", "stopped", None)
        assert states(session) == ["made", "not made", "not made"]
        assert [step.name for step in session.steps][-2:] == ["making", "releasing"]
        assert nothing_is_rented(gpu)
        runner.stop(id)  # nor does one that comes too late
        assert stored(folder) == session

    def test_at_the_limit_it_ends_early_enough_to_be_released_by_then(
        self, new_gpu: NewGpu, folder: Path, clock: JumpingClock
    ) -> None:
        gpu = new_gpu(clock, stalls_on=2)
        runner = Runner(folder, gpu, clock)
        runner.start(BATCH)
        assert runner.wait(60)

        session = stored(folder)
        assert (session.state, session.ending, session.why) == ("released", "limit", None)
        assert states(session) == ["made", "not made", "not made"]
        assert session.price and session.rented_at is not None
        lasts = will_last(gpu, session.limit, session.highest_price)
        releasing = session.steps[-1].started - session.rented_at
        assert lasts - RELEASE_TAKES - 5 <= releasing <= lasts - 60
        assert session.cost() <= session.limit
        assert nothing_is_rented(gpu)

    def test_quitting_releases_and_the_next_start_says_what_was_made(
        self, new_gpu: NewGpu, folder: Path, clock: JumpingClock
    ) -> None:
        gpu = new_gpu(clock)
        runner = Runner(folder, gpu, clock)
        clock.at_wait = self.during(StepName.MAKING, 2, folder, runner.quit)
        runner.start(BATCH)
        assert runner.given_back(60)

        assert not runner.unconfirmed
        assert (stored(folder).state, stored(folder).ending) == ("released", "quit")
        assert nothing_is_rented(gpu)
        took, cost = stored(folder).clock(), stored(folder).cost()
        assert runner.wait(60)

        clock = JumpingClock()
        next_start = Runner(folder, new_gpu(clock), clock)
        next_start.recover()
        assert next_start.wait(60)
        session = stored(folder)
        assert (session.ending, session.why, session.seen) == ("quit", None, False)
        assert session.ended_at
        assert states(session) == ["made", "not made", "not made"]
        assert (session.clock(), session.cost()) == (took, cost)

    def test_a_release_that_fails_is_tried_again_until_one_is_confirmed(
        self, new_gpu: NewGpu, folder: Path, clock: JumpingClock
    ) -> None:
        """Nobody asks for it."""
        gpu = new_gpu(clock, unconfirmed_releases=3)
        runner = Runner(folder, gpu, clock)
        runner.start(BATCH)
        assert runner.wait(60)

        assert not runner.unconfirmed
        session = stored(folder)
        assert (session.state, session.ending) == ("released", "done")
        assert session.clock() >= session.steps[-1].started + 5 + 10 + 20
        assert session.cost() <= session.limit
        assert states(session) == ["made"] * 3
        assert nothing_is_rented(gpu)

    def test_a_release_that_fails_is_not_confirmed_until_one_is(
        self, new_gpu: NewGpu, folder: Path, clock: JumpingClock
    ) -> None:
        gpu = new_gpu(clock, unconfirmed_releases=2)
        runner = Runner(folder, gpu, clock)
        only_when_asked(runner, clock)
        runner.start(BATCH)

        for _ in range(2):
            until(lambda: runner.unconfirmed and not runner.releasing)
            session = stored(folder)
            assert (session.state, session.ending) == ("unconfirmed", "done")
            assert (session.released_at, session.ended_at) == (None, None)
            assert not runner.wait(0)
            clock.time += 100  # it may still cost money
            assert runner.clock(session) >= session.steps[-1].started + 100
            runner.release_again()
            assert runner.releasing or not runner.unconfirmed

        assert runner.wait(60)
        assert not runner.unconfirmed
        session = stored(folder)
        assert (session.state, session.ending) == ("released", "done")
        assert session.clock() >= session.steps[-1].started + 200
        assert states(session) == ["made"] * 3
        assert nothing_is_rented(gpu)

    def test_a_release_that_is_confirmed_hours_later_costs_no_more_than_the_limit(
        self, new_gpu: NewGpu, folder: Path, clock: JumpingClock
    ) -> None:
        """The GPU has stopped itself by then."""
        runner = Runner(folder, new_gpu(clock, unconfirmed_releases=1), clock)
        only_when_asked(runner, clock)
        runner.start(BATCH)
        until(lambda: runner.unconfirmed and not runner.releasing)

        clock.time += 5 * 3600

        session = stored(folder)
        assert session.cost(runner.clock(session)) == pytest.approx(session.limit)
        runner.release_again()
        assert runner.wait(60)
        assert stored(folder).cost() == pytest.approx(session.limit)

    def test_a_release_that_is_not_confirmed_stays_so_over_a_restart(
        self, new_gpu: NewGpu, folder: Path, clock: JumpingClock
    ) -> None:
        runner = Runner(folder, new_gpu(clock, unconfirmed_releases=100), clock)
        runner.start(BATCH)
        until(lambda: runner.unconfirmed)
        runner.quit()
        assert runner.given_back(60)
        assert runner.unconfirmed
        assert runner.wait(60)
        assert stored(folder).state == "unconfirmed"

        clock = JumpingClock()
        clock.away = 1000
        gpu = new_gpu(clock, rented_before=True, unconfirmed_releases=1)
        next_start = Runner(folder, gpu, clock)
        only_when_asked(next_start, clock)
        next_start.recover()
        until(lambda: next_start.unconfirmed and not next_start.releasing)
        assert (stored(folder).state, stored(folder).ending) == ("unconfirmed", "done")

        next_start.release_again()
        assert next_start.wait(60)
        session = stored(folder)
        assert (session.state, session.clock()) == ("released", 1000)
        assert states(session) == ["made"] * 3


def until(true: Callable[[], object], seconds: float = 30) -> None:
    """Wait for something that another thread or process is about to do."""
    give_up = monotonic() + seconds
    while not true():
        assert monotonic() < give_up, "it did not come"
        sleep(0.002)
