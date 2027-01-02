"""Whatever goes wrong, and whenever something is pressed: the GPU is released, the database says
what the provider has confirmed, and the session comes to its end."""

import errno
import sqlite3
import time
from collections.abc import Callable, Iterator
from contextlib import closing
from datetime import UTC, datetime
from itertools import pairwise
from math import inf
from pathlib import Path
from threading import Event, Thread, current_thread
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient

from batches import BATCH
from broken import damage
from clocks import JumpingClock
from servers import HERE, browser
from session_scenarios import nothing_is_rented, only_when_asked, states, stored, until
from syntone import database as database_module
from syntone import runner as runner_module
from syntone.database import NoLibrary, open_database
from syntone.gpu import (
    CannotRent,
    GpuFailed,
    NoStock,
    NotReleased,
    NotWritten,
    Order,
    Rental,
    Step,
)
from syntone.gpu.pretend import PRACTICE, PretendGpu, Scenario
from syntone.library import Library, NewTrack, NotAudio, make_library, open_library
from syntone.runner import BYTES_A_SECOND, NotGivenBack, Quitting, Runner
from syntone.server import create_app
from syntone.server.guard import NO_KEY
from syntone.session import (
    Ending,
    Session,
    SessionRunning,
    Sessions,
    StepName,
    TrackState,
    open_sessions,
)
from tracks import NOON, another

pytestmark = pytest.mark.usefixtures("measured_at_once")

ASKED = {
    "preset": None,
    "prompt": "soft kick",
    "category": "Electronic",
    "mood": "Steady",
    "tempo": 120,
    "length": 10,
    "count": 1,
}


@pytest.fixture
def folder(tmp_path: Path) -> Path:
    make_library(tmp_path / "music").close()
    return tmp_path / "music"


@pytest.fixture(autouse=True)
def no_waiting(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(runner_module, "NEXT_WRITE", 0.01)


def begin(folder: Path, gpu: PretendGpu, clock: JumpingClock | None = None) -> Runner:
    runner = Runner(folder, gpu, clock or JumpingClock())
    runner.start(BATCH)
    return runner


# What is pressed at an awkward moment


@pytest.mark.parametrize("press", ["stop", "quit"])
def test_pressed_just_before_the_gpu_is_rented(folder: Path, press: str) -> None:
    """The release comes first and has nothing to release. Then the rental begins all the same."""
    rented = Event()

    class Late(PretendGpu):
        def rent(
            self, highest_price: float, limit: float, report: Callable[[Step, Rental], None]
        ) -> None:
            runner.stop(1) if press == "stop" else runner.quit()
            assert released.wait(20)
            super().rent(highest_price, limit, report)
            rented.set()

        def release(self, *, lost: bool = False) -> None:
            super().release()
            released.set()

    released = Event()
    gpu = Late()
    runner = Runner(folder, gpu, JumpingClock())
    runner.start(BATCH)
    assert runner.wait(60)

    assert rented.is_set()
    assert nothing_is_rented(gpu)
    session = stored(folder)
    assert (session.state, session.gpu) == ("released", "Pretend GPU")
    assert session.ending == ("given up" if press == "stop" else "quit")
    assert (states(session), bool(session.ended_at)) == (["not made"] * 3, True)


def test_a_release_before_the_gpu_is_asked_for_does_not_hide_a_later_one_that_failed(
    folder: Path,
) -> None:
    """The first one had nothing to release. Then a GPU is asked for, and the answer is lost."""
    released = Event()

    class Lost(PretendGpu):
        asked = False
        fails = True

        def rent(
            self, highest_price: float, limit: float, report: Callable[[Step, Rental], None]
        ) -> None:
            runner.stop(1)
            assert released.wait(20)
            self.asked = True
            raise GpuFailed("The provider's answer was lost.")

        def release(self, *, lost: bool = False) -> None:
            if self.asked and self.fails:
                raise NotReleased("The provider was not reached.")
            released.set()

    gpu, clock = Lost(), JumpingClock()
    runner = Runner(folder, gpu, clock)
    only_when_asked(runner, clock)
    runner.start(BATCH)
    until(lambda: runner.unconfirmed and not runner.releasing)

    session = stored(folder)
    assert (session.state, session.released_at) == ("unconfirmed", None)
    gpu.fails = False
    runner.release_again()
    assert runner.wait(60)
    assert stored(folder).state == "released"


@pytest.mark.parametrize("step", [StepName.STARTING, StepName.LOADING])
@pytest.mark.parametrize("press", ["stop", "quit"])
def test_pressed_while_the_gpu_is_rented(folder: Path, press: str, step: StepName) -> None:
    def at_wait() -> bool:
        if stored(folder).steps[-1].name != step:
            return False
        runner.stop(1) if press == "stop" else runner.quit()
        return True

    clock = JumpingClock(at_wait)
    gpu = PretendGpu(clock=clock, scenario=Scenario(takes=PRACTICE))
    runner = Runner(folder, gpu, clock)
    runner.start(BATCH)
    assert runner.wait(60)

    session = stored(folder)
    assert (session.state, session.ending) == ("released", {"stop": "stopped"}.get(press, press))
    assert states(session) == ["not made"] * 3
    assert [step.name for step in session.steps][-1] == StepName.RELEASING
    assert nothing_is_rented(gpu)


def test_stopped_and_waited_for_before_its_threads_have_begun(
    folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The page can know of the session as soon as it is written."""
    really, waited = Thread.start, []
    waiter = Thread(target=lambda: waited.append(runner.wait(60)))

    def pressed_first(self: Thread) -> None:
        if self.name == "keeper":
            runner.stop(1)
            waiter.start()
            waiter.join(0.2)  # it has to wait for longer
        really(self)

    monkeypatch.setattr(Thread, "start", pressed_first)
    gpu = PretendGpu()
    runner = Runner(folder, gpu, JumpingClock())
    runner.start(BATCH)
    waiter.join(60)

    assert waited == [True]
    session = stored(folder)
    assert (session.state, session.ending) == ("released", "given up")
    assert (states(session), bool(session.ended_at)) == (["not made"] * 3, True)
    assert nothing_is_rented(gpu)


def test_quit_while_it_waits_for_stock(folder: Path) -> None:
    clock = JumpingClock(lambda: runner.quit() or True)
    gpu = PretendGpu(clock=clock, scenario=Scenario(tries_without_stock=inf))
    runner = Runner(folder, gpu, clock)
    runner.start(BATCH)
    assert runner.wait(60)

    session = stored(folder)
    assert (session.state, session.ending, session.cost()) == ("released", "quit", 0)
    assert session.ended_at
    with pytest.raises(Quitting):
        runner.start(BATCH)


def test_stop_as_the_last_track_lands_keeps_all_of_them(folder: Path) -> None:
    class StoppedAtTheEnd(PretendGpu):
        def copy(self, id: str, to: Path) -> None:
            super().copy(id, to)
            if id.endswith("-3"):
                runner.stop(1)
                until(lambda: stored(folder).state == "released")

    gpu = StoppedAtTheEnd()
    runner = Runner(folder, gpu, JumpingClock())
    runner.start(BATCH)
    assert runner.wait(60)

    session = stored(folder)
    assert (session.state, session.ending) == ("released", "stopped")
    assert states(session) == ["made"] * 3
    assert nothing_is_rented(gpu)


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
    gpu = PretendGpu(clock=clock, scenario=Scenario(takes=PRACTICE))
    runner = Runner(folder, gpu, clock)
    runner.start(BATCH)
    assert runner.wait(60)

    session = stored(folder)
    assert (session.state, bool(session.ended_at)) == ("released", True)
    assert session.ending in ("stopped", "quit")
    assert states(session) == ["made", "not made", "not made"]
    assert nothing_is_rented(gpu)


class Refusing(PretendGpu):
    """Its release is not confirmed as long as it `refuses`. `tried` is when each was asked for."""

    def __init__(
        self, clock: JumpingClock, *, refuses: float = inf, rented_before: bool = False
    ) -> None:
        super().__init__(clock=clock, rented_before=rented_before)
        self.refuses = refuses  # so many times still
        self.says = "The provider was not reached."
        self.tried: list[float] = []
        self.lost: list[bool] = []  # whether each was for a rental that may be lost
        self._time = clock

    def release(self, *, lost: bool = False) -> None:
        self.tried.append(self._time.now())
        self.lost.append(lost)
        if self.refuses > 0:
            self.refuses -= 1
            raise NotReleased(self.says)
        super().release()


def test_a_release_that_is_not_confirmed_is_tried_again_by_itself_after_longer_and_longer_pauses(
    folder: Path,
) -> None:
    clock = JumpingClock()
    gpu = Refusing(clock, refuses=9)

    runner = begin(folder, gpu, clock)
    assert runner.wait(60)  # and nobody has pressed anything

    assert not runner.unconfirmed
    assert stored(folder).state == "released"
    assert nothing_is_rented(gpu)
    pauses = [later - sooner for sooner, later in pairwise(gpu.tried[:10])]
    assert pauses == [5, 10, 20, 40, 80, 160, 300, 300, 300]


def test_once_the_gpu_should_have_stopped_itself_the_release_is_tried_on_until_it_is_confirmed(
    folder: Path,
) -> None:
    """Nobody has seen that the GPU stops itself, and a stopped one is not deleted yet."""
    clock = JumpingClock()
    began = clock.now()
    gpu = Refusing(clock, refuses=200)
    told: list[tuple[float, bool]] = []
    clock.at_wait = lambda: told.append((clock.now(), runner.should_have_stopped))
    runner = Runner(folder, gpu, clock)

    runner.start(BATCH)
    assert runner.wait(60)  # and nobody has pressed anything

    session = stored(folder)
    assert session.state == "released"
    assert nothing_is_rented(gpu)
    assert not runner.should_have_stopped
    assert session.price and session.rented_at is not None
    stops = began + session.rented_at + session.limit / session.price * 3600
    # After that it may come once more, at once, for a maker that is not at its end yet.
    until_confirmed = gpu.tried[:201]
    assert until_confirmed[-1] > stops + 10 * 3600
    assert {later - sooner for sooner, later in pairwise(until_confirmed[10:])} == {300}
    assert all(stopped == (now >= stops) for now, stopped in told)
    assert {stopped for _, stopped in told} == {False, True}
    assert session.cost() == pytest.approx(session.limit)


def test_release_again_makes_the_next_try_come_at_once_also_when_the_gpu_should_have_stopped(
    folder: Path,
) -> None:
    clock = JumpingClock()
    gpu = Refusing(clock)
    runner = Runner(folder, gpu, clock)
    clock.hold = lambda: runner.should_have_stopped and not runner.releasing
    runner.start(BATCH)
    until(lambda: runner.should_have_stopped and not runner.releasing)

    tries, now = len(gpu.tried), clock.now()
    runner.release_again()
    until(lambda: len(gpu.tried) > tries and not runner.releasing)
    assert (runner.unconfirmed, runner.should_have_stopped) == (True, True)
    assert gpu.tried[tries:] == [now]
    gpu.refuses = 0
    runner.release_again()
    assert runner.wait(60)
    assert stored(folder).state == "released"
    assert set(gpu.tried[tries:]) == {now}  # once more for a maker that is not at its end yet


def test_a_computer_that_wakes_long_after_the_limit_tries_the_release_until_the_network_is_back(
    folder: Path,
) -> None:
    """The lid was closed while a track was made, and is opened five hours later."""

    def slept() -> None:
        if stored(folder).steps[-1].name == StepName.MAKING and not woke:
            clock.time += 5 * 3600
            woke.append(clock.time)

    woke: list[float] = []
    clock = JumpingClock(slept)
    gpu = Refusing(clock, refuses=1)
    gpu.play(Scenario(takes=PRACTICE))
    runner = begin(folder, gpu, clock)
    assert runner.wait(60)

    session = stored(folder)
    assert gpu.tried[:2] == [woke[0], woke[0] + 5]
    assert (session.state, session.ending) == ("released", "limit")
    assert session.cost() == pytest.approx(session.limit)
    assert nothing_is_rented(gpu)


@pytest.mark.parametrize("away", [20 * 3600, 3 * 3600], ids=["the next morning", "a wrong clock"])
def test_a_start_after_a_crash_tries_the_release_until_it_is_confirmed_whatever_the_time_of_day(
    folder: Path, away: float
) -> None:
    """The network is not up yet. The limit is spent by the time of day, which can be wrong: then
    the GPU runs still."""
    crashed(folder)
    clock = JumpingClock()
    clock.away = away
    gpu = Refusing(clock, refuses=3)
    runner = Runner(folder, gpu, clock)

    runner.recover()
    assert runner.wait(60)

    assert len(gpu.tried) == 4
    assert stored(folder).state == "released"


def test_a_gpu_of_which_nothing_is_known_should_have_stopped_itself_after_a_day(
    folder: Path,
) -> None:
    """An earlier process has left it, and no session says what it was rented for."""
    clock = JumpingClock()
    gpu = Refusing(clock, refuses=400)
    told: list[tuple[float, bool]] = []
    clock.at_wait = lambda: told.append((clock.now(), runner.should_have_stopped))
    runner = Runner(folder, gpu, clock)

    runner.recover()
    assert runner.wait(60)

    a_day = gpu.tried[0] + 24 * 3600
    assert all(stopped == (now >= a_day) for now, stopped in told)
    assert gpu.tried[-1] > a_day
    assert not runner.unconfirmed


def test_why_a_release_is_not_confirmed_is_known_and_logged_until_one_is(
    folder: Path, caplog: pytest.LogCaptureFixture
) -> None:
    clock = JumpingClock()
    gpu = Refusing(clock)
    runner = Runner(folder, gpu, clock)
    only_when_asked(runner, clock)
    assert runner.why_not_released is None

    runner.start(BATCH)
    until(lambda: runner.unconfirmed and not runner.releasing)
    assert runner.why_not_released == "The provider was not reached."
    runner.release_again()
    until(lambda: len(gpu.tried) > 1 and not runner.releasing)
    gpu.says = "There is no key."
    runner.release_again()
    until(lambda: len(gpu.tried) > 2 and not runner.releasing)
    assert runner.why_not_released == "There is no key."

    gpu.refuses = 0
    runner.release_again()
    assert runner.wait(60)
    assert (runner.unconfirmed, runner.why_not_released) == (False, None)
    said = [record.getMessage() for record in caplog.records if record.name == "syntone.runner"]
    assert said == [  # each reason once, not each try
        "the release is not confirmed: The provider was not reached.",
        "the release is not confirmed: There is no key.",
    ]


def test_quit_while_a_release_is_not_confirmed_tries_a_few_times_more(folder: Path) -> None:
    clock = JumpingClock()
    gpu = Refusing(clock)
    runner = begin(folder, gpu, clock)
    until(lambda: runner.unconfirmed)

    gpu.refuses = 2
    runner.quit()

    assert runner.given_back(60)
    assert not runner.unconfirmed
    assert stored(folder).state == "released"
    assert nothing_is_rented(gpu)
    assert runner.wait(60)


def test_quit_does_not_wait_for_what_is_measured_and_the_next_start_goes_on(
    folder: Path, measured_at_once: SimpleNamespace
) -> None:
    measuring, go_on, really = Event(), Event(), measured_at_once.measure

    def slow(*asked: object) -> object:
        measuring.set()
        assert go_on.wait(60)
        return really(*asked)

    measured_at_once.measure = slow
    runner = begin(folder, PretendGpu())
    assert measuring.wait(60)
    until(lambda: stored(folder).state == "released")

    runner.quit()

    assert runner.given_back(20)  # while it is still being measured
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


def test_a_copy_that_this_computer_cannot_write_ends_it_at_once_and_no_more_is_made(
    folder: Path,
) -> None:
    """The disk is full: each further track would be made, paid for and lost."""
    made: list[str] = []
    copied: list[str] = []

    class FullDisk(PretendGpu):
        def make(self, order: Order) -> None:
            made.append(order.id[-1])
            super().make(order)

        def copy(self, id: str, to: Path) -> None:
            copied.append(id[-1])
            if id.endswith("-2"):
                raise NotWritten(
                    f"The track {id} cannot be written to this computer's disk: "
                    "No space left on device."
                )
            super().copy(id, to)

    gpu = FullDisk()
    assert begin(folder, gpu).wait(60)

    session = stored(folder)
    assert (made, copied) == (["1", "2"], ["1", "2"])
    assert (session.state, session.ending) == ("released", "failed")
    assert states(session) == ["made", "failed", "not made"]
    id = session.tracks[1].track
    assert session.why == (
        f"Track 2 was not copied. The track {id} cannot be written to this computer's disk: "
        "No space left on device. No more tracks were made: they would be lost in the same way."
    )
    assert nothing_is_rented(gpu)


def test_a_gpu_that_cannot_be_rented_ends_it_with_the_reason(folder: Path) -> None:
    class NoKey(PretendGpu):
        def rent(
            self, highest_price: float, limit: float, report: Callable[[Step, Rental], None]
        ) -> None:
            raise CannotRent("There is no key.")

    assert begin(folder, NoKey()).wait(60)

    session = stored(folder)
    assert (session.state, session.ending, session.why) == (
        "released",
        "failed",
        "There is no key.",
    )
    assert states(session) == ["not made"] * 3
    assert (session.cost(), session.maybe_rented) == (0, False)


class Counted(PretendGpu):
    """It knows how often a GPU was asked for."""

    asked = 0

    def rent(
        self, highest_price: float, limit: float, report: Callable[[Step, Rental], None]
    ) -> None:
        self.asked += 1
        super().rent(highest_price, limit, report)


def room(
    monkeypatch: pytest.MonkeyPatch,
    folder: Path,
    free: Callable[[], float],
    elsewhere: float = 1e12,
) -> None:
    """From now on the disk that `library/` is on has so many bytes free, and every other one has
    `elsewhere`. No disk is filled."""

    def disk_usage(path: Path) -> SimpleNamespace:
        tracks = path.resolve(strict=True) == (folder / "library").resolve()
        return SimpleNamespace(free=free() if tracks else elsewhere)

    monkeypatch.setattr(runner_module, "disk_usage", disk_usage)


def test_with_too_little_room_for_the_batch_no_gpu_is_asked_for(
    folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Three tracks of 10 seconds take 8.64 MB at most, and 8 MB are free."""
    room(monkeypatch, folder, lambda: 8_000_000)
    gpu = Counted()
    assert begin(folder, gpu).wait(60)

    session = stored(folder)
    assert gpu.asked == 0
    assert (session.state, session.ending) == ("released", "failed")
    assert session.why == (
        "This computer's disk has too little room for the batch: 8 MB are free, and 3 tracks can "
        "take 9 MB. No GPU is rented until there is room."
    )
    assert states(session) == ["not made"] * 3
    assert (session.cost(), session.maybe_rented) == (0, False)


@pytest.mark.parametrize(
    ("there", "here", "asked"), [(8e6, 1e12, 0), (1e12, 8e6, 1)], ids=["full there", "full here"]
)
def test_the_room_is_that_of_the_disk_that_the_tracks_go_to(
    folder: Path,
    tmp_path_factory: pytest.TempPathFactory,
    monkeypatch: pytest.MonkeyPatch,
    there: float,
    here: float,
    asked: int,
) -> None:
    """`library/` is a link to another disk."""
    (folder / "library").rmdir()
    (folder / "library").symlink_to(tmp_path_factory.mktemp("another disk"))
    room(monkeypatch, folder, lambda: there, elsewhere=here)
    gpu = Counted()
    assert begin(folder, gpu).wait(60)

    assert gpu.asked == asked
    assert stored(folder).ending == ("done" if asked else "failed")


@pytest.mark.parametrize("part", ["", "library", "syntone.db"], ids=["all", "tracks", "database"])
def test_while_the_library_is_gone_no_gpu_is_asked_for(
    folder: Path, tmp_path: Path, part: str
) -> None:
    """It is taken away while the session waits for a GPU, and is back later. Nothing is made in its
    place."""
    gone, moved = folder / part, tmp_path / "moved"
    gpu = Counted()
    gpu.play(Scenario(tries_without_stock=1))
    sessions: list[Session] = []
    told: list[str | None] = []

    def look() -> None:
        if not told:
            sessions.append(stored(folder))
            gone.rename(moved)
        elif len(told) == 2:
            assert not gone.exists()
            moved.rename(gone)
        told.append(runner.why_none(sessions[0]))

    clock = JumpingClock(look)
    runner = Runner(folder, gpu, clock)
    runner.start(BATCH)
    assert runner.wait(60)

    assert gpu.asked == 2
    assert told[0] is None
    for away in told[1:3]:
        assert away and away.startswith(f"{gone} is not there." if part else "The music folder")
        assert away.endswith("No GPU is rented until it is back.")
    assert (stored(folder).ending, states(stored(folder))) == ("done", ["made"] * 3)


def takes_away(folder: Path, copy: Path) -> None:
    """The database is gone, and a copy of it as it was is kept somewhere else."""
    with closing(open_database(folder / "syntone.db")) as database:
        database.execute("VACUUM INTO ?", (str(copy),))
    for file in folder.glob("syntone.db*"):
        file.unlink()


def test_a_copy_of_the_database_that_is_put_back_while_it_waits_gets_the_tracks(
    folder: Path, tmp_path: Path
) -> None:
    """As after a look into a backup. What is written goes there, not into the file that is gone."""
    copy, looks = tmp_path / "copy.db", []
    gpu = Counted()
    gpu.play(Scenario(tries_without_stock=1))

    def look() -> None:
        looks.append(True)
        if len(looks) == 1:
            takes_away(folder, copy)
        if len(looks) == 2:
            copy.rename(folder / "syntone.db")

    assert begin(folder, gpu, JumpingClock(look)).wait(60)

    session = stored(folder)
    assert (session.ending, session.why, states(session)) == ("done", None, ["made"] * 3)
    assert gpu.asked == 2
    with open_library(folder) as library:
        assert len(library.tracks()) == 3


def test_a_database_that_is_damaged_while_it_waits_is_told_until_a_whole_one_is_back(
    folder: Path, tmp_path: Path
) -> None:
    """Or one that is half copied still."""
    copy, looks = tmp_path / "copy.db", []
    gpu = Counted()
    gpu.play(Scenario(tries_without_stock=1))
    told: list[str | None] = []

    def look() -> None:
        looks.append(True)
        told.append(runner.why_none(before[0]))
        if len(looks) == 1:
            takes_away(folder, copy)
            (folder / "syntone.db").write_bytes(copy.read_bytes())
            damage(folder)
        if len(looks) == 2:
            copy.replace(folder / "syntone.db")

    before: list[Session] = []
    runner = Runner(folder, gpu, JumpingClock(look))
    before.append(runner.start(BATCH))
    assert runner.wait(60)

    assert told[1] and "syntone.db is damaged. Put back a copy of it" in told[1]
    assert (gpu.asked, states(stored(folder))) == (2, ["made"] * 3)


def test_in_a_database_from_before_the_session_nothing_is_rented_for_it(
    folder: Path, tmp_path: Path
) -> None:
    """Nobody would see that session, nor its cost. The next one begins as if it had not been."""
    copy, looks = tmp_path / "copy.db", []
    with closing(open_database(folder / "syntone.db")) as database:
        database.execute("VACUUM INTO ?", (str(copy),))
    gpu = Counted()
    gpu.play(Scenario(tries_without_stock=1))

    def look() -> None:
        looks.append(True)
        if len(looks) == 1:
            for file in folder.glob("syntone.db*"):
                file.unlink()
            copy.rename(folder / "syntone.db")
            with pytest.raises(SessionRunning):  # and no second GPU is rented beside its own
                runner.start(BATCH)

    runner = begin(folder, gpu, JumpingClock(look))
    assert runner.wait(60)  # nobody goes on trying to write its end into another one

    assert gpu.asked == 1
    assert nothing_is_rented(gpu)
    gpu.play(Scenario())
    runner.start(BATCH)
    assert runner.wait(60)
    assert (stored(folder).ending, states(stored(folder))) == ("done", ["made"] * 3)


def test_while_the_disk_that_the_tracks_go_to_is_away_no_gpu_is_asked_for(
    folder: Path, tmp_path_factory: pytest.TempPathFactory
) -> None:
    """It is taken out while the session waits for a GPU, and is back later."""
    (folder / "library").rmdir()
    disk = tmp_path_factory.mktemp("another disk")
    (folder / "library").symlink_to(disk)
    gpu = Counted()
    gpu.play(Scenario(tries_without_stock=1))
    told: list[str | None] = []

    def look() -> None:
        told.append(runner.why_none(stored(folder)))
        if len(told) == 1:
            disk.rmdir()
        if len(told) == 3:
            disk.mkdir()

    clock = JumpingClock(look)
    runner = Runner(folder, gpu, clock)
    runner.start(BATCH)
    assert runner.wait(60)

    assert gpu.asked == 2
    away = (
        f"{folder / 'library'} is a link to {disk}, which is not there. Connect its disk, or put "
        "it back. No GPU is rented until it is back."
    )
    assert told[:3] == [None, away, away]
    assert (stored(folder).ending, states(stored(folder))) == ("done", ["made"] * 3)


def test_room_that_nobody_can_tell_of_does_not_keep_a_session_from_a_gpu(
    folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A disk that is full all the same ends it at the first copy."""

    def disk_usage(path: Path) -> SimpleNamespace:
        raise PermissionError(1, "Operation not permitted")

    monkeypatch.setattr(runner_module, "disk_usage", disk_usage)
    assert begin(folder, PretendGpu()).wait(60)

    assert (stored(folder).ending, states(stored(folder))) == ("done", ["made"] * 3)


@pytest.mark.parametrize("error", [errno.EIO, errno.EACCES, errno.ESTALE])
def test_a_disk_that_fails_once_while_it_waits_for_stock_is_one_more_try(
    folder: Path, monkeypatch: pytest.MonkeyPatch, error: int
) -> None:
    """As a network share does, or a disk that is slow to wake up. Why is told meanwhile."""
    audio, really = folder / "library", Path.is_dir
    told: list[str | None] = []

    def look() -> None:
        told.append(runner.why_none(stored(folder)))

    def is_dir(self: Path) -> bool:
        if self == audio and len(told) == 2 and current_thread().name == "maker" and not failed:
            failed.append(True)
            raise OSError(error, "It did not work", str(audio))
        return really(self)

    failed: list[bool] = []
    monkeypatch.setattr(Path, "is_dir", is_dir)
    gpu, clock = Counted(), JumpingClock(look)
    gpu.play(Scenario(tries_without_stock=2))
    runner = Runner(folder, gpu, clock)
    runner.start(BATCH)
    assert runner.wait(60)

    assert failed
    assert told[:2] == [None, None]
    assert told[2] and told[2].startswith(f"{audio} cannot be used: It did not work.")
    session = stored(folder)
    assert (session.ending, session.why, states(session)) == ("done", None, ["made"] * 3)
    assert (gpu.asked, session.tries) == (3, 3)


def test_with_just_enough_room_for_the_batch_it_is_made(
    folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    room(monkeypatch, folder, lambda: 3 * 10 * BYTES_A_SECOND)
    assert begin(folder, PretendGpu()).wait(60)

    assert (stored(folder).ending, states(stored(folder))) == ("done", ["made"] * 3)


def test_room_that_goes_while_it_waits_for_stock_is_told_and_nothing_is_rented_until_it_is_back(
    folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    told: list[tuple[int, str | None, int]] = []
    free = {0: 1e9, 1: 1e9, 2: 1e6, 3: 1e6, 4: 2e10}  # by the tries that were in vain
    gpu = Counted(scenario=Scenario(tries_without_stock=2))

    def look() -> None:
        session = stored(folder)
        told.append((session.tries, runner.why_none(session), gpu.asked))

    clock = JumpingClock(look)
    room(monkeypatch, folder, lambda: free[stored(folder).tries])
    runner = begin(folder, gpu, clock)
    assert runner.wait(60)

    little = (
        "This computer's disk has too little room for the batch: 1 MB are free, and 3 tracks can "
        "take 9 MB. No GPU is rented until there is room."
    )
    assert told[:4] == [(1, None, 1), (2, None, 2), (3, little, 2), (4, little, 2)]
    session = stored(folder)
    assert (session.ending, session.why, session.tries) == ("done", None, 4)
    assert gpu.asked == 3


@pytest.mark.parametrize(
    "after", [NoStock("None is free."), CannotRent("There is no key.")], ids=str
)
def test_from_when_a_gpu_is_asked_for_until_it_is_said_that_none_was_rented_one_may_be(
    folder: Path, after: Exception
) -> None:
    """The process may end at any time in between, and the next one has to know."""
    seen: list[bool] = []

    class Tells(PretendGpu):
        def rent(
            self, highest_price: float, limit: float, report: Callable[[Step, Rental], None]
        ) -> None:
            seen.append(stored(folder).maybe_rented)
            raise after

    runner = Runner(folder, Tells(), JumpingClock(lambda: runner.stop(1) or True))
    runner.start(BATCH)
    assert runner.wait(60)

    assert seen == [True]
    assert not stored(folder).maybe_rented


def test_a_rental_that_breaks_before_it_is_known_is_not_said_to_be_none(folder: Path) -> None:
    class Lost(PretendGpu):
        def rent(
            self, highest_price: float, limit: float, report: Callable[[Step, Rental], None]
        ) -> None:
            raise GpuFailed("The provider's answer was lost.")

    assert begin(folder, Lost()).wait(60)

    session = stored(folder)
    assert (session.state, session.ending, session.gpu) == ("released", "failed", None)
    assert session.maybe_rented


def test_after_a_crash_while_a_gpu_was_asked_for_one_may_have_been_rented(folder: Path) -> None:
    with open_sessions(folder) as sessions:
        sessions.set_maybe_rented(sessions.begin(BATCH).id, True)
    runner = Runner(folder, PretendGpu(rented_before=True), JumpingClock())
    runner.recover()
    assert runner.wait(60)

    session = stored(folder)
    assert (session.state, session.ending, session.maybe_rented) == ("released", "quit", True)


def test_once_it_waited_for_stock_a_try_that_goes_wrong_is_one_more_try(
    folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The network is away for a moment, or the database busy."""
    none, away = NoStock("None is free."), CannotRent("The provider was not reached.")
    answers: list[Exception] = [none, away, none, away]
    really, busy = Sessions.add_try, [FULL]

    class Away(PretendGpu):
        def rent(
            self, highest_price: float, limit: float, report: Callable[[Step, Rental], None]
        ) -> None:
            if answers:
                raise answers.pop(0)
            super().rent(highest_price, limit, report)

    def add_try(self: Sessions, id: int) -> None:
        if len(answers) == 1 and busy:  # the third
            raise busy.pop()
        really(self, id)

    monkeypatch.setattr(Sessions, "add_try", add_try)
    assert begin(folder, Away()).wait(60)

    assert not busy
    session = stored(folder)
    assert (session.ending, session.why, session.tries) == ("done", None, 4)
    assert (session.steps[0].ended, states(session)) == (4 * 30, ["made"] * 3)


def test_what_the_provider_says_of_a_try_without_stock_is_told_while_it_waits(
    folder: Path, caplog: pytest.LogCaptureFixture
) -> None:
    """From the first try on. It goes on until there is a GPU, or until it is given up."""
    words = "The provider refused it: come back later."
    answers = [NoStock("None is free.", said=words)] * 2 + [NoStock("None is free.")]
    told: list[str | None] = []

    class Says(PretendGpu):
        def rent(
            self, highest_price: float, limit: float, report: Callable[[Step, Rental], None]
        ) -> None:
            if answers:
                raise answers.pop(0)
            super().rent(highest_price, limit, report)

    clock = JumpingClock(lambda: told.append(runner.why_none(stored(folder))))
    runner = Runner(folder, Says(), clock)
    runner.start(BATCH)
    assert runner.wait(60)

    assert told[:3] == [words, words, None]
    session = stored(folder)
    assert (session.ending, session.why, session.tries) == ("done", None, 3)
    said = [record.getMessage() for record in caplog.records if record.name == "syntone.runner"]
    assert said == [f"no GPU could be rented: {words}"]  # once, not at each try


@pytest.mark.parametrize("earlier", [0, 1])
def test_a_session_that_gets_no_thread_has_failed_and_the_next_one_can_begin(
    folder: Path, monkeypatch: pytest.MonkeyPatch, earlier: int
) -> None:
    """Also when it was stopped just then. The runner is left as it was, with the `earlier` one."""
    really = Thread.start

    def fails(self: Thread) -> None:
        if self.name == "keeper":
            runner.stop(earlier + 1)
            raise RuntimeError("can't start new thread")
        really(self)

    def refused(*asked: object) -> None:
        raise CannotRent("There is no key.")

    gpu = PretendGpu()
    runner = Runner(folder, gpu, JumpingClock())
    if earlier:
        with monkeypatch.context() as no_key:  # two that make tracks in one second share their ids
            no_key.setattr(gpu, "rent", refused)
            runner.start(BATCH)
            assert runner.wait(60)
    with monkeypatch.context() as no_threads:
        no_threads.setattr(Thread, "start", fails)
        session = runner.start(BATCH)

    assert (session.state, session.ending, session.maybe_rented) == ("released", "failed", False)
    assert session.why == "Something went wrong in Syntone: can't start new thread."
    assert (states(session), bool(session.ended_at)) == (["not made"] * 3, True)
    assert runner.wait(1)
    assert runner.given_back(0)
    with pytest.raises(LookupError):
        runner.stop(session.id)
    if earlier:
        runner.stop(earlier)  # it is the newest one that began

    runner.start(BATCH)
    assert runner.wait(60)
    assert stored(folder).ending == "done"
    runner.quit()
    assert runner.given_back(20)


FULL = sqlite3.OperationalError("database or disk is full")


@pytest.mark.parametrize(
    "write",
    ["set_rented", "next_step", "set_track", "set_ending", "set_released", "set_over"]
    + ["set_maybe_rented"],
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


@pytest.fixture
def busy(tmp_path_factory: pytest.TempPathFactory) -> sqlite3.OperationalError:
    """What SQLite says of a database that another writer holds for longer than a write waits."""
    path = tmp_path_factory.mktemp("busy") / "held.db"
    with (
        closing(sqlite3.connect(path, autocommit=True)) as holder,
        closing(sqlite3.connect(path, timeout=0, autocommit=True)) as other,
    ):
        holder.execute("BEGIN IMMEDIATE")
        with pytest.raises(sqlite3.OperationalError, match="locked") as refused:
            other.execute("BEGIN IMMEDIATE")
    assert refused.value.sqlite_errorcode == sqlite3.SQLITE_BUSY
    return refused.value


def test_the_maker_goes_on_when_another_writer_held_the_database_for_longer_than_a_write_waits(
    folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The other app stalls inside a write while the second track is made. The GPU is paid for, and
    what it has made is not copied yet."""
    monkeypatch.setattr(database_module, "PATIENCE", 0.05)
    refused, really = Event(), Sessions.next_step

    def next_step(self: Sessions, *asked: Any, **more: Any) -> None:
        try:
            really(self, *asked, **more)
        except sqlite3.OperationalError:
            refused.set()
            raise

    def hold() -> None:
        last = stored(folder).steps[-1]
        if not holding and (last.name, last.track) == (StepName.MAKING, 2):
            other.execute("BEGIN IMMEDIATE")
            holding.append(Thread(target=let_go))
            holding[0].start()

    def let_go() -> None:
        assert refused.wait(60)
        other.execute("COMMIT")

    monkeypatch.setattr(Sessions, "next_step", next_step)
    holding: list[Thread] = []
    clock = JumpingClock(hold)
    with closing(
        sqlite3.connect(folder / "syntone.db", autocommit=True, check_same_thread=False)
    ) as other:
        assert begin(
            folder, PretendGpu(clock=clock, scenario=Scenario(takes=PRACTICE)), clock
        ).wait(60)
        holding[0].join(60)

    session = stored(folder)
    assert refused.is_set()
    assert (session.ending, session.why, states(session)) == ("done", None, ["made"] * 3)


@pytest.mark.parametrize("press", ["stop", "limit", "quit"])
def test_the_gpu_is_released_also_while_the_maker_waits_for_a_busy_database(
    folder: Path, monkeypatch: pytest.MonkeyPatch, press: str
) -> None:
    """The database is held until the GPU is gone, and the maker would try for a minute."""
    monkeypatch.setattr(database_module, "PATIENCE", 0.05)
    refused, released, really = Event(), Event(), Sessions.next_step

    class Alarmed(JumpingClock):
        alarm: Callable[[], object]

        def at(self, moment: float, call: Callable[[], object]) -> Callable[[], None]:
            self.alarm = call
            return super().at(moment, call)

    class Releases(PretendGpu):
        def release(self, *, lost: bool = False) -> None:
            super().release()
            released.set()

    def next_step(self: Sessions, *asked: Any, **more: Any) -> None:
        try:
            really(self, *asked, **more)
        except sqlite3.OperationalError:
            refused.set()
            raise

    def hold() -> None:
        last = stored(folder).steps[-1]
        if not other.in_transaction and (last.name, last.track) == (StepName.MAKING, 2):
            other.execute("BEGIN IMMEDIATE")

    monkeypatch.setattr(Sessions, "next_step", next_step)
    clock = Alarmed(hold)
    gpu = Releases(clock=clock, scenario=Scenario(takes=PRACTICE))
    with closing(
        sqlite3.connect(folder / "syntone.db", autocommit=True, check_same_thread=False)
    ) as other:
        runner = begin(folder, gpu, clock)
        assert refused.wait(60)
        clock.at_wait = lambda: None
        {"stop": lambda: runner.stop(1), "limit": clock.alarm, "quit": runner.quit}[press]()
        assert released.wait(30)  # and not only after the minute
        assert other.in_transaction
        assert nothing_is_rented(gpu)
        assert press != "quit" or runner.given_back(30)
        other.execute("COMMIT")

    assert runner.wait(60)
    if press == "quit":  # there was no time to write it
        runner = Runner(folder, gpu, JumpingClock())
        runner.recover()
        assert runner.wait(60)
    session = stored(folder)
    ending = "stopped" if press == "stop" else press
    assert (session.state, session.ending) == ("released", ending)
    assert states(session) == ["made", "not made", "not made"]


@pytest.mark.parametrize(
    "write", ["set_maybe_rented", "set_rented", "next_step", "set_track", "add_try"]
)
def test_a_write_of_the_maker_that_finds_the_database_busy_is_tried_again(
    folder: Path, monkeypatch: pytest.MonkeyPatch, busy: sqlite3.OperationalError, write: str
) -> None:
    """Each write in turn is refused its first three times."""
    left, really = [busy] * 3, getattr(Sessions, write)

    def refused(self: Sessions, *asked: object, **more: object) -> None:
        if left and current_thread().name == "maker":
            raise left.pop()
        really(self, *asked, **more)

    monkeypatch.setattr(Sessions, write, refused)
    gpu = PretendGpu()
    gpu.play(Scenario(tries_without_stock=1))
    assert begin(folder, gpu).wait(60)

    session = stored(folder)
    assert not left
    assert (session.ending, session.why, states(session)) == ("done", None, ["made"] * 3)
    assert session.tries == 1


def test_a_database_that_stays_busy_ends_the_session_after_a_while(
    folder: Path, monkeypatch: pytest.MonkeyPatch, busy: sqlite3.OperationalError
) -> None:
    monkeypatch.setattr(runner_module, "BUSY_FOR", 0.05)
    really, tries = Sessions.set_track, []

    def refused(self: Sessions, *asked: Any, **more: Any) -> None:
        if current_thread().name == "maker":
            tries.append(asked)
            raise busy
        really(self, *asked, **more)

    monkeypatch.setattr(Sessions, "set_track", refused)
    gpu = PretendGpu()
    assert begin(folder, gpu).wait(60)

    session = stored(folder)
    assert len(tries) > 1
    assert (session.state, session.ending) == ("released", "failed")
    assert session.why == (
        f"Another program keeps {folder / 'syntone.db'} locked. Try again, or quit that program."
    )
    assert nothing_is_rented(gpu)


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


def test_a_release_that_breaks_is_not_confirmed(folder: Path) -> None:
    class Breaks(PretendGpu):
        broken = False

        def release(self, *, lost: bool = False) -> None:
            if not self.broken:
                self.broken = True
                raise ValueError("a fault of ours")
            super().release()

    gpu, clock = Breaks(), JumpingClock()
    runner = Runner(folder, gpu, clock)
    only_when_asked(runner, clock)
    runner.start(BATCH)
    until(lambda: runner.unconfirmed and not runner.releasing)
    assert stored(folder).state == "unconfirmed"
    assert runner.why_not_released == "Something went wrong in Syntone: a fault of ours."

    runner.release_again()
    assert runner.wait(60)
    assert stored(folder).state == "released"
    assert nothing_is_rented(gpu)


@pytest.mark.parametrize("crash", [False, True])
def test_the_release_is_when_it_was_confirmed_however_late_that_is_written(
    folder: Path, monkeypatch: pytest.MonkeyPatch, crash: bool
) -> None:
    really, there_is_room, asked = Sessions.set_released, Event(), []

    def full(self: Sessions, id: int, at: float, on: datetime) -> None:
        asked.append((at, on))
        if not there_is_room.is_set():
            raise FULL
        really(self, id, at, on)

    monkeypatch.setattr(Sessions, "set_released", full)
    clock = JumpingClock()
    clock.away = 1000
    if crash:
        crashed(folder)
        runner = Runner(folder, PretendGpu(rented_before=True), clock)
        runner.recover()
    else:
        runner = begin(folder, PretendGpu(), clock)
    # One that came before the maker was at its end is not written again: the next one counts.
    until(lambda: len(asked) > 1 and asked[-1] == asked[-2] and stored(folder).ending)
    counts, released = asked[-1], runner.clock(stored(folder))

    clock.time += 2400
    clock.away += 2400
    count = len(asked)
    until(lambda: len(asked) > count + 1)

    # It is known all the same.
    written = stored(folder)
    assert written.state == "running"
    known = runner.known(written)
    assert (known.state, known.clock()) == ("released", released)
    there_is_room.set()
    assert runner.wait(60)
    session = stored(folder)
    assert (session.state, session.clock()) == ("released", released)
    assert set(asked[count:]) == {counts}
    assert known.released_at
    assert session.released_at == known.released_at.replace(microsecond=0)


# The library is taken away while the session runs


@pytest.mark.parametrize("ends", ["by itself", "by Stop now", "by a quit"])
def test_the_gpu_is_released_also_when_the_music_folder_is_gone(
    folder: Path, tmp_path: Path, ends: str
) -> None:
    """The session stays as it was written last. It comes to its end once the folder is back: here,
    or after a quit at the next start."""
    moved, built = tmp_path / "moved", tmp_path / "dist"
    (built / "assets").mkdir(parents=True)
    said = f"The music folder {folder} is not there."

    class Loses(PretendGpu):
        def make(self, order: Order) -> None:
            super().make(order)
            if order.id.endswith("-2"):
                folder.rename(moved)
                if ends == "by Stop now":
                    for who in (stranger, client):  # the runner would catch what fails here
                        stops.append(who.post("/api/session/1/stop"))
                if ends == "by a quit":
                    runner.quit()

    gpu, stops = Loses(), []
    runner = Runner(folder, gpu, JumpingClock())
    client = browser(create_app(built, runner))
    stranger = TestClient(client.app, base_url=HERE)
    runner.start(BATCH)

    until(lambda: moved.exists() and runner.known(stored(moved)).state == "released")
    if ends == "by Stop now":
        unknown, pressed = stops
        assert unknown.status_code == 403
        assert (pressed.status_code, said in pressed.json()["detail"]) == (503, True)
    assert nothing_is_rented(gpu)
    refused = client.post("/api/session", json={"limit": 1, "highest_price": 1, "tracks": [ASKED]})
    assert refused.status_code == (409 if ends == "by a quit" else 503)
    assert not folder.exists()
    if ends == "by a quit":
        assert runner.given_back(20)
        assert runner.wait(20)
        assert not runner.unconfirmed
        moved.rename(folder)
        runner = Runner(folder, PretendGpu(), JumpingClock())
        runner.recover()
    else:
        assert not runner.wait(0.1)
        moved.rename(folder)
    assert runner.wait(60)

    session = stored(folder)
    assert (session.ending == "stopped") == (ends == "by Stop now")
    assert (session.state, bool(session.ended_at)) == ("released", True)
    assert states(session)[0] == "made"
    assert set(states(session)[1:]) <= {"failed", "not made"}


def test_a_copy_of_the_database_that_is_put_back_while_tracks_are_made_gets_them(
    folder: Path, tmp_path: Path
) -> None:
    """They are paid for. The first one is found by its file, for it was being made."""
    copy = tmp_path / "copy.db"

    class Swaps(PretendGpu):
        def make(self, order: Order) -> None:
            super().make(order)
            if order.id.endswith("-1"):
                takes_away(folder, copy)
                copy.rename(folder / "syntone.db")

    gpu = Swaps()
    assert begin(folder, gpu).wait(60)

    session = stored(folder)
    assert (session.state, session.ending, session.why) == ("released", "done", None)
    assert states(session) == ["made"] * 3
    with open_library(folder) as library:
        assert len(library.tracks()) == 3
    assert nothing_is_rented(gpu)


def test_a_database_that_goes_while_a_track_is_made_ends_the_session_before_the_next_one(
    folder: Path, tmp_path: Path
) -> None:
    """Nobody can say what becomes of that one. The GPU does not wait for an answer."""
    gone, moved = folder / "syntone.db", tmp_path / "moved"
    made: list[str] = []
    released = Event()

    class Loses(PretendGpu):
        def make(self, order: Order) -> None:
            super().make(order)
            made.append(order.id[-1])
            if not moved.exists():
                gone.rename(moved)

        def release(self, *, lost: bool = False) -> None:
            super().release()
            released.set()

    gpu = Loses()
    runner = begin(folder, gpu)
    assert released.wait(60)

    assert nothing_is_rented(gpu)
    moved.rename(gone)
    assert runner.wait(60)
    session = stored(folder)
    assert made == ["1"]
    assert (session.state, session.ending) == ("released", "failed")
    assert session.why == (
        f"{gone} is not there. Put back the one that was there before the next start of Syntone, "
        "which makes a new one."
    )
    assert states(session) == ["made", "not made", "not made"]


@pytest.mark.parametrize("part", ["", "library"], ids=["all", "tracks"])
def test_a_track_that_cannot_be_copied_as_the_library_is_gone_is_the_last_that_is_made(
    folder: Path, tmp_path: Path, part: str
) -> None:
    """Each further one would be paid for and lost. The GPU is released while the library is still
    away, and the session says what was wrong."""
    gone, moved = folder / part, tmp_path / "moved"
    made: list[str] = []

    class Loses(PretendGpu):
        def make(self, order: Order) -> None:
            super().make(order)
            made.append(order.id[-1])
            if made == ["1", "2"]:
                gone.rename(moved)

    gpu = Loses()
    runner = begin(folder, gpu)
    until(lambda: moved.exists() and runner.known(stored(folder if part else moved)).released_at)

    assert nothing_is_rented(gpu)
    assert not gone.exists()
    moved.rename(gone)
    assert runner.wait(60)
    session = stored(folder)
    assert made == ["1", "2"]
    assert (session.state, session.ending) == ("released", "failed")
    assert states(session) == ["made", "failed", "not made"]
    away = (
        f"{gone} is not there. Put back the one that was there before the next start of Syntone, "
        "which makes a new one."
        if part
        else f"The music folder {folder} is not there. Connect its disk, or put the folder back."
    )
    assert session.why == (
        f"Track 2 was not copied. {away} No more tracks were made: they would be lost in the same "
        "way."
    )


def test_a_copy_that_fails_as_the_disk_fails_says_so_of_its_track(
    folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    audio, really = folder / "library", Path.is_dir
    fails: list[bool] = []

    def is_dir(self: Path) -> bool:
        if self == audio and fails and current_thread().name == "maker":
            raise OSError(errno.EIO, "Input/output error", str(audio))
        return really(self)

    class Fails(PretendGpu):
        def copy(self, id: str, to: Path) -> None:
            fails.append(True)
            raise NotWritten("It cannot be written.")

    monkeypatch.setattr(Path, "is_dir", is_dir)
    gpu = Fails()
    assert begin(folder, gpu).wait(60)

    session = stored(folder)
    assert (session.state, session.ending) == ("released", "failed")
    assert session.why == (
        f"Track 1 was not copied. {audio} cannot be used: Input/output error. No more tracks were "
        "made: they would be lost in the same way."
    )
    assert nothing_is_rented(gpu)


@pytest.mark.parametrize("breaks", ["all", "tracks", "database"])
def test_a_release_that_is_not_confirmed_is_told_and_asked_for_also_without_a_library(
    folder: Path, tmp_path: Path, breaks: str
) -> None:
    """To a page, also one that is opened only then. Nobody asks for the release but this one."""
    moved, clock = tmp_path / "moved", JumpingClock()
    gone = {"all": folder, "tracks": folder / "library", "database": folder / "syntone.db"}[breaks]

    class Breaks(Refusing):
        def make(self, order: Order) -> None:
            super().make(order)
            if not moved.exists():
                gone.rename(moved)
                runner.stop(1)

    gpu = Breaks(clock)
    runner = Runner(folder, gpu, clock)
    only_when_asked(runner, clock)
    (tmp_path / "dist/assets").mkdir(parents=True)
    client = browser(create_app(tmp_path / "dist", runner))
    runner.start(BATCH)
    until(lambda: runner.unconfirmed and not runner.releasing)

    not_confirmed = {"unconfirmed": True, "asking": False, "why": gpu.says}
    answer = client.get("/api/session")
    assert answer.status_code == 503
    assert f"{gone} is not there" in answer.json()["detail"]
    assert answer.json()["release"] == not_confirmed | {"should_have_stopped": False}

    gpu.refuses, tries = 0, len(gpu.tried)
    without_key = TestClient(client.app, base_url=HERE).post("/api/release")
    assert (without_key.status_code, without_key.json()) == (403, {"detail": NO_KEY})
    assert (runner.releasing, len(gpu.tried)) == (False, tries)
    assert client.post("/api/release").status_code == 503
    until(lambda: not client.get("/api/session").json()["release"]["unconfirmed"])
    assert len(gpu.tried) > tries  # once more for a maker that is not at its end yet
    assert nothing_is_rented(gpu)
    assert client.get("/api/session").json()["release"]["why"] is None
    assert client.get("/api/session").status_code == 503

    moved.rename(gone)
    assert runner.wait(60)
    assert client.get("/api/session").json()["session"]["state"] == "released"


class Held(PretendGpu):
    """An earlier process has rented it. A release ends when the test says so."""

    def __init__(self) -> None:
        super().__init__(rented_before=True)
        self.releasing, self.go_on = Event(), Event()

    def release(self, *, lost: bool = False) -> None:
        self.releasing.set()
        assert self.go_on.wait(60)
        super().release()


def test_what_an_earlier_process_could_not_confirm_is_told_also_once_the_library_goes(
    folder: Path, tmp_path: Path
) -> None:
    """Until the provider has confirmed it now, which the library is not needed for."""
    crashed(folder)
    with open_sessions(folder) as sessions:
        sessions.set_unconfirmed(1)
    gpu, moved = Held(), tmp_path / "moved"
    runner = Runner(folder, gpu, JumpingClock())
    (tmp_path / "dist/assets").mkdir(parents=True)
    client = browser(create_app(tmp_path / "dist", runner))
    runner.recover()
    assert gpu.releasing.wait(20)
    there = client.get("/api/session")

    folder.rename(moved)

    gone = client.get("/api/session")
    assert (there.status_code, gone.status_code) == (200, 503)
    assert gone.json()["release"] == there.json()["release"]
    assert gone.json()["release"]["unconfirmed"]
    gpu.go_on.set()
    until(lambda: not client.get("/api/session").json()["release"]["unconfirmed"])
    assert nothing_is_rented(gpu)
    assert client.get("/api/session").status_code == 503
    moved.rename(folder)
    assert runner.wait(60)
    assert stored(folder).state == "released"


def test_of_a_release_nothing_is_said_until_the_session_before_could_be_read(
    folder: Path, tmp_path: Path
) -> None:
    """The library goes as Syntone starts. The one that it cannot read may have a GPU."""
    crashed(folder)
    with open_sessions(folder) as sessions:
        sessions.set_unconfirmed(1)
    moved, clock = tmp_path / "moved", JumpingClock()
    gpu = Refusing(clock, refuses=0)
    runner = Runner(folder, gpu, clock)
    (tmp_path / "dist/assets").mkdir(parents=True)
    client = browser(create_app(tmp_path / "dist", runner))
    folder.rename(moved)
    runner.recover()
    until(lambda: gpu.tried and not runner.releasing)

    answer = client.get("/api/session")
    assert (answer.status_code, answer.json()["release"]) == (503, None)

    moved.rename(folder)
    assert runner.wait(60)
    assert gpu.lost == [False, True]
    answer = client.get("/api/session")
    assert (answer.status_code, answer.json()["release"]["unconfirmed"]) == (200, False)


def test_a_release_that_is_not_confirmed_is_told_beside_a_damaged_library(
    folder: Path, tmp_path: Path
) -> None:
    clock = JumpingClock()
    gpu = Refusing(clock)
    runner = Runner(folder, gpu, clock)
    only_when_asked(runner, clock)
    (tmp_path / "dist/assets").mkdir(parents=True)
    client = browser(create_app(tmp_path / "dist", runner))
    runner.start(BATCH)
    until(lambda: runner.unconfirmed and not runner.releasing)
    with closing(open_database(folder / "syntone.db")) as database:
        database.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    damage(folder)

    answer = client.get("/api/session")

    assert (answer.status_code, answer.json()["release"]["unconfirmed"]) == (503, True)
    assert "is damaged. Put back a copy" in answer.json()["detail"]
    gpu.refuses = 0
    client.post("/api/release")
    until(lambda: nothing_is_rented(gpu))
    until(lambda: not client.get("/api/session").json()["release"]["unconfirmed"])
    runner.quit()  # its end is never written
    assert runner.wait(60)


def test_no_gpu_is_rented_for_a_library_that_is_gone(folder: Path) -> None:
    runner = Runner(folder, PretendGpu(), JumpingClock())
    folder.rename(folder.with_name("moved"))

    with pytest.raises(NoLibrary):
        runner.start(BATCH)

    assert runner.wait(0)
    assert not folder.exists()


@pytest.mark.parametrize("part", ["library", "syntone.db"])
def test_no_session_is_begun_while_a_part_of_the_library_is_gone(
    folder: Path, tmp_path: Path, part: str
) -> None:
    """Each press of Make says so, and once it is back a session begins as if nothing was."""
    gpu = Counted()
    runner = Runner(folder, gpu, JumpingClock())
    (folder / part).rename(tmp_path / "moved")

    for _ in range(2):
        with pytest.raises(NoLibrary, match=f"{part} is not there"):
            runner.start(BATCH)

    assert runner.wait(0)
    (tmp_path / "moved").rename(folder / part)
    assert runner.start(BATCH).id == 1
    assert runner.wait(60)
    assert (gpu.asked, stored(folder).ending) == (1, "done")


# The next start


def crashed(folder: Path, minute: str = "20260301-0900") -> None:
    """A process that is gone made the first track, and was measuring the second and copying the
    third, whose audio is there. `minute` is in their ids."""
    with open_sessions(folder) as sessions:
        id = sessions.begin(BATCH).id
        sessions.set_rented(id, "Pretend GPU", 0.25, "synthesised", at=30)
        gpu = PretendGpu()
        gpu.rent(1, 1, lambda *_: None)
        for number, state in enumerate(("made", "measuring", "copying"), start=1):
            sessions.next_step(id, StepName.MAKING, 300 + number, number)
            track = f"{minute}0{number}-electronic-{number}"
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
    assert runner.wait(60)


@pytest.fixture
def local(monkeypatch: pytest.MonkeyPatch) -> Iterator[Callable[[str], None]]:
    """Sets the time zone of the computer."""

    def set_zone(zone: str) -> None:
        monkeypatch.setenv("TZ", zone)
        time.tzset()

    yield set_zone
    monkeypatch.undo()
    time.tzset()


@pytest.mark.parametrize("measured_in", ["CET-1CEST,M3.5.0,M10.5.0/3", "JST-9"])
def test_a_track_keeps_the_time_it_was_made_whatever_the_time_is_where_it_is_measured(
    folder: Path, local: Callable[[str], None], measured_in: str
) -> None:
    """In central Europe it is a quarter past two twice that night. They were made in the second."""
    crashed(folder, minute="20261025-0215")
    with closing(open_database(folder / "syntone.db")) as database:
        database.execute("UPDATE sessions SET started_at = '2026-10-25T01:10:00Z'")
    local(measured_in)

    runner = Runner(folder, PretendGpu(rented_before=True), JumpingClock())
    runner.recover()
    assert runner.wait(60)

    with open_library(folder) as library:
        assert [track.made_at for track in library.tracks()] == [
            datetime(2026, 10, 25, 1, 15, second, tzinfo=UTC) for second in (3, 2)
        ]


def asked_for(folder: Path) -> None:
    """A process that is gone had asked for a GPU, and no more is known."""
    with open_sessions(folder) as sessions:
        sessions.set_maybe_rented(sessions.begin(BATCH).id, True)


def waiting(folder: Path) -> None:
    """A process that is gone waited for stock: its last try had found none."""
    with open_sessions(folder) as sessions:
        id = sessions.begin(BATCH).id
        sessions.set_maybe_rented(id, True)
        sessions.add_try(id)


def released(folder: Path) -> None:
    """A process that is gone was quit once its GPU was released, before all was measured."""
    with open_sessions(folder) as sessions:
        id = sessions.begin(BATCH).id
        sessions.set_maybe_rented(id, True)
        sessions.set_rented(id, "Pretend GPU", 0.25, "synthesised", at=30)
        sessions.set_ending(id, Ending.QUIT, None, at=300)
        sessions.set_released(id, at=305, on=NOON)


@pytest.mark.parametrize(
    ("left", "lost"),
    [
        (asked_for, True),
        (crashed, True),
        (waiting, False),
        (released, False),
        (None, False),
    ],
)
def test_a_start_asks_the_provider_when_the_session_before_may_have_a_gpu_that_nobody_released(
    folder: Path, left: Callable[[Path], None] | None, lost: bool
) -> None:
    """The computer may have been switched off before the GPU knew of its rental: then the GPU
    would say at once that nothing is rented."""
    if left:
        left(folder)
    clock = JumpingClock()
    gpu = Refusing(clock, refuses=0)
    runner = Runner(folder, gpu, clock)

    runner.recover()
    assert runner.wait(60)

    assert gpu.lost == [lost]


def test_a_gpu_that_may_be_lost_is_not_said_to_be_released_until_the_provider_has_confirmed_it(
    folder: Path,
) -> None:
    asked_for(folder)
    clock = JumpingClock()
    gpu = Refusing(clock)
    gpu.says = "There is no key."
    runner = Runner(folder, gpu, clock)
    only_when_asked(runner, clock)

    runner.recover()
    until(lambda: runner.unconfirmed and not runner.releasing)

    assert (stored(folder).state, stored(folder).released_at) == ("unconfirmed", None)
    assert runner.why_not_released == "There is no key."
    with pytest.raises(SessionRunning):  # the one before is not over
        runner.start(BATCH)
    gpu.refuses = 0
    runner.release_again()
    assert runner.wait(60)
    assert stored(folder).state == "released"
    assert gpu.lost == [True, True]


def test_a_session_that_runs_is_known_to_its_gpu(folder: Path) -> None:
    clock = JumpingClock()
    gpu = Refusing(clock, refuses=2)
    assert begin(folder, gpu, clock).wait(60)

    assert not any(gpu.lost)


def test_a_track_that_was_deleted_before_its_session_was_over_was_made(folder: Path) -> None:
    """It came into the library, and the process was gone before it could say so."""
    crashed(folder)
    second = stored(folder).tracks[1].track
    assert second
    with open_library(folder) as library:
        library.add(another(2, id=second), not_for_me_at=NOON)
        library.delete(second)

    runner = Runner(folder, PretendGpu(rented_before=True), JumpingClock())
    runner.recover()
    assert runner.wait(60)

    session = stored(folder)
    assert states(session) == ["made"] * 3
    assert session.ended_at
    with open_library(folder) as library:
        assert [track.id for track in library.tracks()] == [session.tracks[2].track]


def test_a_track_that_is_deleted_just_before_it_is_measured_was_made(
    folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    crashed(folder)
    second = stored(folder).tracks[1].track
    assert second
    with open_library(folder) as library:
        library.add(another(2, id=second), not_for_me_at=NOON)
    really = Library.track

    def deleted_first(self: Library, id: str) -> object:
        with monkeypatch.context() as patched:
            patched.setattr(Library, "track", really)
            if id == second and self.tracks():
                self.delete(second)
            return self.track(id)

    monkeypatch.setattr(Library, "track", deleted_first)
    runner = Runner(folder, PretendGpu(rented_before=True), JumpingClock())
    runner.recover()
    assert runner.wait(60)

    assert states(stored(folder)) == ["made"] * 3


def test_a_track_whose_file_is_lost_before_it_is_measured_has_failed(folder: Path) -> None:
    """It was never in the library, so it is not one that was deleted there."""
    crashed(folder)
    second = stored(folder).tracks[1].track
    (folder / "library" / f"{second}.flac").unlink()

    runner = Runner(folder, PretendGpu(rented_before=True), JumpingClock())
    runner.recover()
    assert runner.wait(60)

    session = stored(folder)
    assert states(session) == ["made", "failed", "made"]
    assert session.ended_at


def measuring_fails(measured_at_once: SimpleNamespace, wrong: Exception) -> list[str]:
    """From now on the second track of a batch is not measured: `wrong` is raised. Gives the ids of
    the tracks that were tried, as they come."""
    tried, really = [], measured_at_once.measure

    def measure(audio: Path, asked_tempo: float) -> object:
        tried.append(audio.stem)
        if audio.stem.endswith("-2"):
            raise wrong
        return really(audio, asked_tempo)

    measured_at_once.measure = measure
    return tried


NOT_MEASURED = (
    "Track 2 is copied, but could not be measured yet. Syntone tries again at its next start."
)


def test_a_track_whose_measuring_went_wrong_is_measured_at_the_next_start(
    folder: Path, measured_at_once: SimpleNamespace
) -> None:
    """The Mac was short of memory for a moment. The track is paid for, and its audio is whole."""
    really = measured_at_once.measure
    tried = measuring_fails(measured_at_once, MemoryError())
    assert begin(folder, PretendGpu()).wait(60)

    session = stored(folder)
    second = session.tracks[1].track
    assert second
    assert (session.ending, states(session)) == ("done", ["made", "measuring", "made"])
    assert (session.why, bool(session.ended_at)) == (NOT_MEASURED, True)
    assert tried.count(second) == 2  # as it was copied, and once more at the end
    assert (folder / "library" / f"{second}.flac").is_file()
    with open_library(folder) as library:
        assert second not in [track.id for track in library.tracks()]

    measured_at_once.measure = really
    runner = Runner(folder, PretendGpu(), JumpingClock())
    runner.recover()
    assert runner.wait(60)

    session = stored(folder)
    assert (session.ending, session.why, states(session)) == ("done", None, ["made"] * 3)
    with open_library(folder) as library:
        assert library.track(second).model == "synthesised"
        assert library.track(second).is_new


def test_what_is_said_of_tracks_that_are_not_measured_is_true_after_each_start(
    folder: Path, measured_at_once: SimpleNamespace
) -> None:
    """Of several, one is named: the first that is still to be measured."""
    fail, really = {"1", "2", "3"}, measured_at_once.measure

    def measure(audio: Path, asked_tempo: float) -> object:
        if audio.stem[-1] in fail:
            raise MemoryError
        return really(audio, asked_tempo)

    measured_at_once.measure = measure
    assert begin(folder, PretendGpu()).wait(60)
    said = [stored(folder).why]
    for measured in "1", "3", "2":
        fail.remove(measured)
        runner = Runner(folder, PretendGpu(), JumpingClock())
        runner.recover()
        assert runner.wait(60)
        said.append(stored(folder).why)

    assert said == [NOT_MEASURED.replace("2", "1", 1), NOT_MEASURED, NOT_MEASURED, None]


def test_a_track_that_failed_is_named_before_one_that_is_still_to_be_measured(
    folder: Path, measured_at_once: SimpleNamespace
) -> None:
    def measure(audio: Path, asked_tempo: float) -> object:
        if audio.stem.endswith("-3"):
            raise NotAudio("it is none")
        raise MemoryError

    measured_at_once.measure = measure
    assert begin(folder, PretendGpu()).wait(60)

    assert states(stored(folder)) == ["measuring", "measuring", "failed"]
    assert stored(folder).why == "Track 3 could not be measured."


def test_a_track_that_fails_for_good_at_a_later_start_is_named_as_long_as_the_session_is_kept(
    folder: Path, measured_at_once: SimpleNamespace
) -> None:
    """Until then another one was named, that is still to be measured."""
    really = measured_at_once.measure
    wrong: dict[str, Exception] = {"1": MemoryError(), "2": MemoryError()}

    def measure(audio: Path, asked_tempo: float) -> object:
        if audio.stem[-1] in wrong:
            raise wrong[audio.stem[-1]]
        return really(audio, asked_tempo)

    def start() -> tuple[list[str], str | None]:
        runner = Runner(folder, PretendGpu(), JumpingClock())
        runner.recover()
        assert runner.wait(60)
        return states(stored(folder)), stored(folder).why

    measured_at_once.measure = measure
    assert begin(folder, PretendGpu()).wait(60)
    assert stored(folder).why == NOT_MEASURED.replace("2", "1", 1)
    wrong["2"] = NotAudio("it is none")
    assert start() == (["measuring", "failed", "made"], "Track 2 could not be measured.")
    del wrong["1"]
    assert start() == (["made", "failed", "made"], "Track 2 could not be measured.")


def test_what_else_failed_in_a_session_stays_when_its_last_track_is_measured(
    folder: Path, measured_at_once: SimpleNamespace
) -> None:
    class CopiesBadly(PretendGpu):
        def copy(self, id: str, to: Path) -> None:
            if id.endswith("-1"):
                raise GpuFailed("The connection was lost.")
            super().copy(id, to)

    really = measured_at_once.measure
    measuring_fails(measured_at_once, MemoryError())
    assert begin(folder, CopiesBadly()).wait(60)
    measured_at_once.measure = really
    runner = Runner(folder, PretendGpu(), JumpingClock())
    runner.recover()
    assert runner.wait(60)

    assert states(stored(folder)) == ["failed", "made", "made"]
    assert stored(folder).why == "Track 1 was not copied. The connection was lost."


def test_a_track_that_cannot_be_measured_is_tried_at_each_start_while_its_audio_is_there(
    folder: Path, measured_at_once: SimpleNamespace
) -> None:
    tried = measuring_fails(measured_at_once, ValueError("a fault in what measures"))
    assert begin(folder, PretendGpu()).wait(60)
    second = stored(folder).tracks[1].track
    assert second

    for start in 1, 2:
        runner = Runner(folder, PretendGpu(), JumpingClock())
        runner.recover()
        assert runner.wait(60)
        assert states(stored(folder)) == ["made", "measuring", "made"]
        assert tried.count(second) == 2 + start

    (folder / "library" / f"{second}.flac").unlink()  # nothing is left to measure
    runner = Runner(folder, PretendGpu(), JumpingClock())
    runner.recover()
    assert runner.wait(60)
    assert states(stored(folder)) == ["made", "failed", "made"]
    assert stored(folder).why == "Track 2 could not be measured."


def goes_while_it_is_measured(
    measured_at_once: SimpleNamespace, track: str, gone: Path, moved: Path
) -> None:
    """Once, as the audio of this track of a batch is about to be read."""
    really = measured_at_once.measure

    def measure(audio: Path, asked_tempo: float) -> object:
        if audio.stem.endswith(f"-{track}"):
            measured_at_once.measure = really
            gone.rename(moved)
        return really(audio, asked_tempo)

    measured_at_once.measure = measure


@pytest.mark.parametrize("part", ["", "library"], ids=["all", "tracks"])
def test_a_track_whose_library_goes_while_it_is_measured_is_measured_once_it_is_back(
    folder: Path, tmp_path: Path, measured_at_once: SimpleNamespace, part: str
) -> None:
    """Its audio is not to be seen, and it is whole."""
    gone, moved = folder / part, tmp_path / "moved"
    goes_while_it_is_measured(measured_at_once, "3", gone, moved)
    runner = begin(folder, PretendGpu())

    until(lambda: moved.exists() and runner.known(stored(folder if part else moved)).released_at)
    assert not runner.wait(0.1)
    moved.rename(gone)
    assert runner.wait(60)

    session = stored(folder)
    assert (session.state, session.ending, session.why) == ("released", "done", None)
    assert states(session) == ["made"] * 3


def test_a_track_whose_library_goes_while_its_audio_is_looked_for_counts_once_it_is_back(
    folder: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """It was copied, and the process ended before it had written that."""
    crashed(folder)
    third, moved = stored(folder).tracks[2].track, tmp_path / "moved"
    really = Library.audio

    def audio(self: Library, id: str) -> Path:
        if id == third and not moved.exists():
            monkeypatch.setattr(Library, "audio", really)
            folder.rename(moved)
        return really(self, id)

    monkeypatch.setattr(Library, "audio", audio)
    runner = Runner(folder, PretendGpu(rented_before=True), JumpingClock())
    runner.recover()
    until(moved.exists)
    assert not runner.wait(0.1)
    moved.rename(folder)
    assert runner.wait(60)

    assert states(stored(folder)) == ["made"] * 3


def test_a_track_of_an_earlier_session_whose_library_goes_while_it_is_measured_is_not_given_up(
    folder: Path, tmp_path: Path, measured_at_once: SimpleNamespace
) -> None:
    """At one start the folder goes, and at the next it is back."""
    really, moved = measured_at_once.measure, tmp_path / "moved"
    measuring_fails(measured_at_once, MemoryError())
    assert begin(folder, PretendGpu()).wait(60)
    measured_at_once.measure = really
    goes_while_it_is_measured(measured_at_once, "2", folder, moved)

    for state in ("measuring", "made"):
        runner = Runner(folder, PretendGpu(), JumpingClock())
        runner.recover()
        assert runner.wait(60)
        if moved.exists():
            moved.rename(folder)
        assert states(stored(folder)) == ["made", state, "made"]


def test_a_track_of_an_earlier_session_that_was_not_measured_is_measured_at_the_next_start(
    folder: Path, measured_at_once: SimpleNamespace
) -> None:
    """Another session was made since, and nothing was started again in between."""
    really = measured_at_once.measure
    measuring_fails(measured_at_once, MemoryError())
    assert begin(folder, PretendGpu()).wait(60)
    second = stored(folder).tracks[1].track
    assert second
    measured_at_once.measure = really
    with open_sessions(folder) as sessions:  # one that was given up, with no track of its own
        later = sessions.begin(BATCH)
        sessions.set_ending(later.id, Ending.GIVEN_UP, None, 0)
        sessions.set_released(later.id, 0, NOON)
        sessions.set_over(later.id)
    with closing(open_database(folder / "syntone.db")) as database:
        database.execute("UPDATE sessions SET started_at = '2026-10-25T01:10:00Z' WHERE id = 1")
        database.execute("UPDATE session_steps SET started = 315 WHERE track = 2 AND session = 1")

    runner = Runner(folder, PretendGpu(), JumpingClock())
    runner.recover()
    assert runner.wait(60)

    with open_library(folder) as library:
        assert library.track(second).model == "synthesised"
        assert library.track(second).made_at == datetime(2026, 10, 25, 1, 15, 15, tzinfo=UTC)
    with open_sessions(folder) as sessions:
        assert sessions.not_measured() == []
    assert stored(folder).id == later.id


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
    clock = JumpingClock()
    gpu = Refusing(clock, refuses=0)
    runner = Runner(folder, gpu, clock)
    runner.recover()
    assert runner.wait(60)

    assert not left
    assert (stored(folder).state, stored(folder).ending) == ("released", "quit")
    assert states(stored(folder)) == ["made"] * 3
    # Once it was read, it said that a GPU may be rented: the provider is asked for that one, too.
    assert gpu.lost == [False, True]


def test_nothing_begins_until_an_earlier_session_was_looked_for(
    folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The first look failed. The second one would find the new session, and end it."""
    really, looks = Sessions.newest, []
    looking, go_on = Event(), Event()

    def newest(self: Sessions) -> Session | None:
        looks.append(True)
        if len(looks) == 1:
            raise FULL
        if len(looks) == 2:
            looking.set()
            assert go_on.wait(20)
        return really(self)

    monkeypatch.setattr(Sessions, "newest", newest)
    runner = Runner(folder, PretendGpu(), JumpingClock())
    runner.recover()
    assert looking.wait(20)
    with pytest.raises(NotGivenBack, match="could not be read yet"):
        runner.start(BATCH)

    go_on.set()
    assert runner.wait(60)
    runner.start(BATCH)
    assert runner.wait(60)
    assert stored(folder).ending == Ending.DONE


def test_a_session_that_begins_right_after_the_release_is_its_own(
    folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Nobody looks for an earlier one any more, which would end it."""
    really, looks, begun = Sessions.newest, [], Event()

    def newest(self: Sessions) -> Session | None:
        if current_thread().name == "keeper":
            looks.append(True)
            if len(looks) == 2:
                assert begun.wait(20)
        return really(self)

    monkeypatch.setattr(Sessions, "newest", newest)
    runner = Runner(folder, PretendGpu(), JumpingClock())
    runner.recover()
    until(lambda: looks and not runner.releasing)
    runner.start(BATCH)
    begun.set()
    assert runner.wait(60)

    session = stored(folder)
    assert (session.ending, session.why, states(session)) == ("done", None, ["made"] * 3)


def test_each_start_releases_first_and_nothing_is_rented_until_that_is_confirmed(
    folder: Path,
) -> None:
    releasing, go_on = Event(), Event()

    class Slow(PretendGpu):
        def release(self, *, lost: bool = False) -> None:
            releasing.set()
            assert go_on.wait(60)
            super().release()

    clock = JumpingClock()
    gpu = Slow(scenario=Scenario(unconfirmed_releases=1), rented_before=True)
    gpu.play(Scenario())  # from the next rental on
    runner = Runner(folder, gpu, clock)
    only_when_asked(runner, clock)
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


def test_a_rental_that_nobody_knew_of_ends_the_session_and_is_released(folder: Path) -> None:
    """Nobody called `recover`, or the provider forgot to say so."""
    gpu = PretendGpu(rented_before=True)
    assert begin(folder, gpu).wait(60)

    session = stored(folder)
    assert (session.state, session.ending) == ("released", "failed")
    assert session.why and "not confirmed" in session.why
    runner = begin(folder, gpu)
    with pytest.raises(LookupError):
        runner.stop(session.id)
    assert runner.wait(60)


def test_only_the_session_that_runs_can_be_stopped(folder: Path) -> None:
    runner = Runner(folder, PretendGpu(), JumpingClock())
    with pytest.raises(LookupError):
        runner.stop(1)
    runner.release_again()
    runner.quit()
    assert runner.given_back(0)
