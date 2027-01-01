"""The clock that a session goes by: practice runs on one that is quicker than the real one."""

import sys
import time
from datetime import UTC, datetime, timedelta
from threading import Event, Lock

import pytest

from other_process import wait_until
from syntone.clock import Clock


class SleepingComputer:
    """In the place of `time.clock_gettime`: the seconds of the clock that is asked for, and those
    that the computer has slept. `asked` are the clocks that were asked for."""

    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.asked: list[int] = []
        self._slept = 0.0
        self._lock = Lock()
        self._real = time.clock_gettime
        monkeypatch.setattr(time, "clock_gettime", self._seconds)

    def sleep(self, seconds: float) -> None:
        with self._lock:
            self._slept += seconds

    def _seconds(self, clock: int) -> float:
        with self._lock:
            self.asked.append(clock)
            return self._real(clock) + self._slept


def test_a_quick_clock_counts_more_seconds_and_waits_fewer() -> None:
    quick, began = Clock(speed=1000), time.monotonic()
    before = quick.now()

    assert not quick.wait(50, until=Event())

    assert quick.now() - before >= 50
    assert 0.05 <= time.monotonic() - began < 5


def test_a_wait_ends_when_what_it_waits_for_is_there() -> None:
    there = Event()
    there.set()

    assert Clock().wait(3600, until=there)


def test_something_can_be_called_at_a_moment_and_taken_back() -> None:
    clock, called, taken_back = Clock(speed=1000), Event(), Event()
    now = clock.now()

    clock.at(now + 50, taken_back.set)()
    clock.at(now + 50, called.set)

    assert called.wait(5)
    assert clock.now() >= now + 50
    assert not taken_back.is_set()


def test_so_many_quick_seconds_later_it_is_another_time_of_day() -> None:
    noon = datetime(2026, 3, 2, 12, tzinfo=UTC)

    assert Clock(speed=10).after(noon, 600) == noon + timedelta(minutes=1)


def test_a_time_of_day_was_so_many_quick_seconds_ago() -> None:
    minute = datetime.now(UTC) - timedelta(minutes=1)

    assert 600 <= Clock(speed=10).since(minute) < 700


def test_its_seconds_are_those_of_a_clock_that_goes_on_while_the_computer_sleeps(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A rented GPU costs money while a Mac sleeps. `time.monotonic()` stands still there."""
    computer = SleepingComputer(monkeypatch)
    clock = Clock(speed=10)
    before = clock.now()

    computer.sleep(3600)

    assert clock.now() - before >= 36000
    goes_on = time.CLOCK_MONOTONIC if sys.platform == "darwin" else time.CLOCK_BOOTTIME
    assert set(computer.asked) == {goes_on}


def test_what_was_to_be_called_while_the_computer_slept_is_called_a_second_after_it_wakes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A wait stands still while the computer sleeps, so one long wait would come an hour late."""
    computer = SleepingComputer(monkeypatch)
    clock, called = Clock(), Event()
    clock.at(clock.now() + 3600, called.set)
    wait_until(lambda: len(computer.asked) > 1)  # it has seen that an hour is left, and waits

    computer.sleep(3600)

    assert called.wait(20)  # it looks each second: many times that, and far from the hour
