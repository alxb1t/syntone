"""A clock for tests: it jumps, so that nobody waits."""

from collections.abc import Callable
from datetime import datetime
from threading import Event, Lock

from syntone.clock import Clock

SOON = 20  # real seconds for another thread to do what it has to; it takes a moment


class JumpingClock(Clock):
    """It stands still but for a wait, which jumps to its end.

    `at_wait` is called at the start of each, on the waiting thread, with the time that has not
    passed yet: a look at what is there meanwhile. When it says True, it has done something that
    ends this wait, and no time passes until then. What was to be called `at` a moment is called
    when a wait comes to it, and ends that wait too.

    While `hold` says True a wait ends by its event only, however long that takes: no time passes.
    """

    def __init__(self, at_wait: Callable[[], object] = lambda: None) -> None:
        super().__init__()
        self.time = 1000.0
        self.at_wait = at_wait
        self.hold: Callable[[], object] = lambda: False
        self.away = 0.0  # seconds since any time of day
        self._lock = Lock()
        self._alarms: list[tuple[float, Callable[[], object]]] = []

    def now(self) -> float:
        return self.time

    def wait(self, seconds: float, until: Event) -> bool:
        if self.hold():
            return until.wait()  # a test that is over leaves it so
        if self.at_wait() is True:
            assert until.wait(SOON), "what waits was not ended"
        if until.is_set():
            return True
        with self._lock:
            end = self.time + seconds
            due = next((alarm for alarm in self._alarms if alarm[0] <= end), None)
            self.time = max(self.time, due[0]) if due else end
        if due:
            self._alarms.remove(due)
            due[1]()
            assert until.wait(SOON), "what waits was not ended"
        return until.is_set()

    def at(self, moment: float, call: Callable[[], object]) -> Callable[[], None]:
        alarm = (moment, call)
        self._alarms.append(alarm)
        return lambda: self._alarms.remove(alarm) if alarm in self._alarms else None

    def since(self, moment: datetime) -> float:
        return self.away
