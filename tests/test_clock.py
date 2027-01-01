"""The clock that a session goes by: practice runs on one that is quicker than the real one."""

import time
from datetime import UTC, datetime, timedelta
from threading import Event

from syntone.clock import Clock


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
