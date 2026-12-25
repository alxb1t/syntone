"""Whatever goes wrong, and whenever something is pressed: the GPU is released, the database says
what the provider has confirmed, and the session comes to its end."""

import sqlite3
from collections.abc import Callable
from pathlib import Path
from threading import Event, Thread

import pytest

from batches import BATCH
from clocks import JumpingClock
from session_scenarios import nothing_is_rented, states, stored, until
from syntone import runner as runner_module
from syntone.gpu import CannotRent, GpuFailed, Order, Rental, Step
from syntone.gpu.pretend import PRACTICE, PretendGpu
from syntone.library import Library, NewTrack, open_library
from syntone.runner import NotGivenBack, Quitting, Runner
from syntone.session import Ending, Sessions, StepName, TrackState, open_sessions


@pytest.fixture
def folder(tmp_path: Path) -> Path:
    open_library(tmp_path).close()
    return tmp_path


@pytest.fixture(autouse=True)
def no_waiting(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(runner_module, "NEXT_WRITE", 0.01)


@pytest.fixture
def measures_nothing(monkeypatch: pytest.MonkeyPatch) -> None:
    """For a test in which it does not matter: each track counts as measured at once."""

    def measured(self: object, sessions: Sessions, track: object) -> None:
        sessions.set_track(self.session.id, track.number, TrackState.MADE)  # ty: ignore

    monkeypatch.setattr("syntone.runner._Run._measure", measured)


def begin(folder: Path, gpu: PretendGpu, clock: JumpingClock | None = None) -> Runner:
    runner = Runner(folder, gpu, clock or JumpingClock())
    runner.start(BATCH)
    return runner


# What is pressed at an awkward moment


@pytest.mark.usefixtures("measures_nothing")
@pytest.mark.parametrize("press", ["stop", "quit"])
def test_pressed_just_before_the_gpu_is_rented(folder: Path, press: str) -> None:
    """The release comes first and has nothing to release. Then the rental begins all the same."""
    rentals: list[Rental] = []

    class Late(PretendGpu):
        def rent(
            self, highest_price: float, limit: float, report: Callable[[Step, Rental], None]
        ) -> Rental:
            runner.stop(1) if press == "stop" else runner.quit()
            assert released.wait(20)
            rentals.append(super().rent(highest_price, limit, report))
            return rentals[0]

        def release(self) -> None:
            super().release()
            released.set()

    released = Event()
    gpu = Late()
    runner = Runner(folder, gpu, JumpingClock())
    runner.start(BATCH)
    assert runner.wait(60)

    assert rentals
    assert nothing_is_rented(gpu)
    session = stored(folder)
    assert (session.state, session.gpu) == ("released", "Pretend GPU")
    assert session.ending == ("given up" if press == "stop" else "quit")
    assert (states(session), bool(session.ended_at)) == (["not made"] * 3, True)


@pytest.mark.usefixtures("measures_nothing")
@pytest.mark.parametrize("step", [StepName.STARTING, StepName.LOADING])
@pytest.mark.parametrize("press", ["stop", "quit"])
def test_pressed_while_the_gpu_is_rented(folder: Path, press: str, step: StepName) -> None:
    def at_wait() -> bool:
        if stored(folder).steps[-1].name != step:
            return False
        runner.stop(1) if press == "stop" else runner.quit()
        return True

    clock = JumpingClock(at_wait)
    gpu = PretendGpu(takes=PRACTICE, clock=clock)
    runner = Runner(folder, gpu, clock)
    runner.start(BATCH)
    assert runner.wait(60)

    session = stored(folder)
    assert (session.state, session.ending) == ("released", {"stop": "stopped"}.get(press, press))
    assert states(session) == ["not made"] * 3
    assert [step.name for step in session.steps][-1] == StepName.RELEASING
    assert nothing_is_rented(gpu)


def test_quit_while_it_waits_for_stock(folder: Path) -> None:
    clock = JumpingClock(lambda: runner.quit() or True)
    gpu = PretendGpu(in_stock=False, clock=clock)
    runner = Runner(folder, gpu, clock)
    runner.start(BATCH)
    assert runner.wait(60)

    session = stored(folder)
    assert (session.state, session.ending, session.cost()) == ("released", "quit", 0)
    assert session.ended_at
    with pytest.raises(Quitting):
        runner.start(BATCH)


@pytest.mark.usefixtures("measures_nothing")
def test_stop_as_the_last_track_lands_keeps_all_of_them(folder: Path) -> None:
    class StoppedAtTheEnd(PretendGpu):
        def copy(self, id: str, to: Path) -> None:
            super().copy(id, to)
            if id.endswith("-3"):
                runner.stop(1)
                until(lambda: stored(folder).state == "released")

    gpu = StoppedAtTheEnd()
    runner = begin(folder, gpu)
    assert runner.wait(60)

    session = stored(folder)
    assert (session.state, session.ending) == ("released", "stopped")
    assert states(session) == ["made"] * 3
    assert nothing_is_rented(gpu)


@pytest.mark.usefixtures("measures_nothing")
def test_all_of_it_at_once(folder: Path) -> None:
    """Stop now twice, the limit and quit: one ending, one release that counts."""

    def at_wait() -> bool:
        if stored(folder).steps[-1].track != 2:
            return False
        clock.time += 3600
        for press in (lambda: runner.stop(1), lambda: runner.stop(1), runner.quit):
            Thread(target=press).start()
        return True

    clock = JumpingClock(at_wait)
    gpu = PretendGpu(takes=PRACTICE, clock=clock)
    runner = Runner(folder, gpu, clock)
    runner.start(BATCH)
    assert runner.wait(60)

    session = stored(folder)
    assert (session.state, bool(session.ended_at)) == ("released", True)
    assert session.ending in ("stopped", "quit")
    assert states(session) == ["made", "not made", "not made"]
    assert nothing_is_rented(gpu)


@pytest.mark.usefixtures("measures_nothing")
def test_quit_while_a_release_is_not_confirmed_tries_again_by_itself(folder: Path) -> None:
    gpu = PretendGpu(unconfirmed_releases=3)
    runner = begin(folder, gpu)
    until(lambda: runner.unconfirmed)

    runner.quit()

    assert runner.given_back(60)
    assert not runner.unconfirmed
    assert stored(folder).state == "released"
    assert nothing_is_rented(gpu)


def test_quit_does_not_wait_for_what_is_measured_and_the_next_start_goes_on(
    folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from syntone import measure

    measuring, go_on, really = Event(), Event(), measure.measure

    def slow(*asked: object) -> object:
        measuring.set()
        assert go_on.wait(60)
        return really(*asked)  # ty: ignore

    monkeypatch.setattr(measure, "measure", slow)
    runner = begin(folder, PretendGpu())
    assert measuring.wait(60)
    until(lambda: stored(folder).state == "released")

    runner.quit()

    assert runner.given_back(0)
    go_on.set()
    assert runner.wait(60)
    assert states(stored(folder)) == ["made", "measuring", "measuring"]
    assert stored(folder).ended_at is None

    runner = Runner(folder, PretendGpu(), JumpingClock())
    runner.recover()
    assert runner.wait(60)
    session = stored(folder)
    assert (session.ending, states(session), session.why) == ("done", ["made"] * 3, None)
    assert session.ended_at
    with open_library(folder) as library:
        assert len(library.tracks()) == 3


# What goes wrong


@pytest.mark.usefixtures("measures_nothing")
def test_a_copy_that_fails_is_tried_once_more_and_then_the_next_track_is_made(folder: Path) -> None:
    tries: list[str] = []

    class CopiesBadly(PretendGpu):
        def copy(self, id: str, to: Path) -> None:
            tries.append(id[-1])
            if id.endswith("-2") or tries == ["1"]:
                raise GpuFailed("The connection was lost.")
            super().copy(id, to)

    assert begin(folder, CopiesBadly()).wait(60)

    session = stored(folder)
    assert tries == ["1", "1", "2", "2", "3"]
    assert states(session) == ["made", "failed", "made"]
    assert (session.state, session.ending) == ("released", "done")
    assert session.why == "Track 2 was not copied. The connection was lost."


@pytest.mark.usefixtures("measures_nothing")
def test_a_gpu_that_cannot_be_rented_ends_it_with_the_reason(folder: Path) -> None:
    class NoKey(PretendGpu):
        def rent(
            self, highest_price: float, limit: float, report: Callable[[Step, Rental], None]
        ) -> Rental:
            raise CannotRent("There is no key.")

    assert begin(folder, NoKey()).wait(60)

    session = stored(folder)
    assert (session.state, session.ending, session.why) == (
        "released",
        "failed",
        "There is no key.",
    )
    assert states(session) == ["not made"] * 3
    assert session.cost() == 0


FULL = sqlite3.OperationalError("database or disk is full")


@pytest.mark.usefixtures("measures_nothing")
@pytest.mark.parametrize(
    "write", ["set_rented", "next_step", "set_track", "set_ending", "set_released", "set_over"]
)
@pytest.mark.parametrize("wrong", [FULL, RuntimeError("a fault of ours")], ids=["full", "fault"])
def test_the_database_cannot_be_written_for_a_while(
    folder: Path, monkeypatch: pytest.MonkeyPatch, write: str, wrong: Exception
) -> None:
    """Each write in turn fails its first three times."""
    left = [wrong] * 3
    really = getattr(Sessions, write)

    def fails(self: Sessions, *asked: object, **more: object) -> None:
        if left:
            raise left.pop()
        really(self, *asked, **more)

    monkeypatch.setattr(Sessions, write, fails)
    gpu = PretendGpu()
    assert begin(folder, gpu).wait(60)

    session = stored(folder)
    assert (session.state, bool(session.ended_at)) == ("released", True)
    assert nothing_is_rented(gpu)
    assert set(states(session)) <= {"made", "failed", "not made"}
    if write in ("set_rented", "next_step", "set_track"):
        assert session.ending == "failed"
        assert session.why == f"Something went wrong in Syntone: {wrong}."
        assert session.gpu  # it is known what was rented, in the end


@pytest.mark.usefixtures("measures_nothing")
def test_a_copied_track_counts_also_when_that_could_not_be_written(
    folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    really = Sessions.set_track

    def full(self: Sessions, id: int, number: int, state: TrackState, *more: str) -> None:
        if state == TrackState.MEASURING and not failed:
            failed.append(True)
            raise FULL
        really(self, id, number, state, *more)

    failed: list[bool] = []
    monkeypatch.setattr(Sessions, "set_track", full)
    assert begin(folder, PretendGpu()).wait(60)

    assert states(stored(folder)) == ["made", "not made", "not made"]


def test_a_measured_track_that_cannot_be_written_yet_is_written_later(
    folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    left, really = [FULL] * 2, Library.add

    def full(self: Library, new: NewTrack, *more: object) -> object:
        if left:
            raise left.pop()
        return really(self, new, *more)  # ty: ignore

    monkeypatch.setattr(Library, "add", full)
    assert begin(folder, PretendGpu()).wait(60)

    assert not left
    assert states(stored(folder)) == ["made"] * 3


@pytest.mark.usefixtures("measures_nothing")
def test_a_release_that_breaks_is_not_confirmed(folder: Path) -> None:
    class Breaks(PretendGpu):
        broken = False

        def release(self) -> None:
            if not self.broken:
                self.broken = True
                raise ValueError("a fault of ours")
            super().release()

    gpu = Breaks()
    runner = begin(folder, gpu)
    until(lambda: runner.unconfirmed and not runner.releasing)
    assert stored(folder).state == "unconfirmed"

    runner.release_again()
    assert runner.wait(60)
    assert stored(folder).state == "released"
    assert nothing_is_rented(gpu)


# The next start


def crashed(folder: Path) -> None:
    """A process that is gone made the first track, and was measuring the second and copying the
    third, whose audio is there."""
    with open_sessions(folder) as sessions:
        id = sessions.begin(BATCH).id
        sessions.set_rented(id, "Pretend GPU", 0.25, "synthesised", at=30)
        gpu = PretendGpu()
        gpu.rent(1, 1, lambda *_: None)
        for number, state in enumerate(("made", "measuring", "copying"), start=1):
            sessions.next_step(id, StepName.MAKING, 300 + number, number)
            track = f"20260301-09000{number}-electronic-{number}"
            sessions.set_track(id, number, TrackState(state), track)
            if number > 1:
                gpu.make(Order(id=track, prompt="", tempo=120, length=10, seed=number))
                gpu.copy(track, folder / "library" / f"{track}.flac")


@pytest.mark.parametrize(("away", "clock"), [(1000, 1000), (1e6, 3630), (0, 303)])
def test_after_a_crash_the_gpu_is_released_and_every_copied_track_counts(
    folder: Path, away: float, clock: float
) -> None:
    """Nobody saw when the GPU was gone: until now, at most until its limit was spent."""
    crashed(folder)
    gpu, jumping = PretendGpu(rented_before=True), JumpingClock()
    jumping.away = away

    runner = Runner(folder, gpu, jumping)
    runner.recover()
    assert runner.wait(60)

    session = stored(folder)
    assert (session.state, session.ending) == ("released", "quit")
    assert session.why and "the most it can have been" in session.why
    assert session.clock() == clock
    assert session.cost() == pytest.approx((clock - 30) / 3600 * 0.25)
    assert states(session) == ["made"] * 3
    with open_library(folder) as library:
        assert [track.model for track in library.tracks()] == ["synthesised"] * 2
    runner.start(BATCH)
    runner.quit()


def test_a_session_that_cannot_be_read_at_the_start_is_ended_later(
    folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    crashed(folder)
    really, left = Sessions.newest, [FULL] * 3

    def fails(self: Sessions) -> object:
        if left:
            raise left.pop()
        return really(self)

    monkeypatch.setattr(Sessions, "newest", fails)
    runner = Runner(folder, PretendGpu(), JumpingClock())
    runner.recover()
    assert runner.wait(60)

    assert not left
    assert (stored(folder).state, stored(folder).ending) == ("released", "quit")
    assert states(stored(folder)) == ["made"] * 3


@pytest.mark.usefixtures("measures_nothing")
def test_each_start_releases_first_and_nothing_is_rented_until_that_is_confirmed(
    folder: Path,
) -> None:
    releasing, go_on = Event(), Event()

    class Slow(PretendGpu):
        def release(self) -> None:
            releasing.set()
            assert go_on.wait(60)
            super().release()

    runner = Runner(folder, Slow(rented_before=True, unconfirmed_releases=1), JumpingClock())
    runner.recover()  # it comes back at once
    assert releasing.wait(20)
    assert (runner.releasing, runner.unconfirmed) == (True, False)
    with pytest.raises(NotGivenBack, match="being released"):
        runner.start(BATCH)

    go_on.set()
    until(lambda: runner.unconfirmed and not runner.releasing)
    with pytest.raises(NotGivenBack, match="not confirmed"):
        runner.start(BATCH)

    runner.release_again()
    assert runner.wait(60)
    runner.start(BATCH)
    assert runner.wait(60)
    assert stored(folder).ending == Ending.DONE


@pytest.mark.usefixtures("measures_nothing")
def test_a_rental_that_nobody_knew_of_ends_the_session_and_is_released(folder: Path) -> None:
    """Nobody called `recover`, or the provider forgot to say so."""
    gpu = PretendGpu(rented_before=True)
    assert begin(folder, gpu).wait(60)

    session = stored(folder)
    assert (session.state, session.ending) == ("released", "failed")
    assert session.why and "not confirmed" in session.why
    with pytest.raises(LookupError):
        begin(folder, gpu).stop(session.id)


def test_only_the_session_that_runs_can_be_stopped(folder: Path) -> None:
    runner = Runner(folder, PretendGpu(), JumpingClock())
    with pytest.raises(LookupError):
        runner.stop(1)
    runner.release_again()
    runner.quit()
    assert runner.given_back(0)
