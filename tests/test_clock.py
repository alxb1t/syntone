"""The clock that a session goes by: practice runs on one that is quicker than the real one."""

import time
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
