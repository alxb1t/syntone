"""A clock for tests: it jumps, so that nobody waits."""

from collections.abc import Callable
from threading import Event

from syntone.clock import Clock


class JumpingClock(Clock):
    """It stands still but for a wait, which jumps to its end. `at_wait` is called at the start of
    each, on the waiting thread, with the time that has not passed yet: a look at what is there
    meanwhile."""

    def __init__(self, at_wait: Callable[[], object] = lambda: None) -> None:
        super().__init__()
        self.time = 1000.0
        self.at_wait = at_wait

    def now(self) -> float:
        return self.time

    def wait(self, seconds: float, until: Event) -> bool:
        self.at_wait()
        if until.is_set():
            return True
        self.time += seconds
        return False
