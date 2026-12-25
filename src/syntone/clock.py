"""The seconds that a session goes by."""

import time
from threading import Event


class Clock:
    """Counts seconds, `speed` of them in each real one. Practice runs on a quick clock: a GPU's
    time, its cost, the limit and every wait of a session go by the one clock they are given."""

    def __init__(self, speed: float = 1) -> None:
        self._speed = speed

    def now(self) -> float:
        """Seconds since some moment before."""
        return time.monotonic() * self._speed

    def wait(self, seconds: float, until: Event) -> bool:
        """Block for so many seconds, or less when `until` is set by then. Says whether it is."""
        return until.wait(seconds / self._speed)
