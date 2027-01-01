"""The seconds that a session goes by."""

import time
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from threading import Event, Thread

# One that goes on while the computer sleeps, as the GPU's cost does. On a Mac that is MONOTONIC;
# `time.monotonic()` stands still there.
ALWAYS = getattr(time, "CLOCK_BOOTTIME", time.CLOCK_MONOTONIC)


class Clock:
    """Counts seconds, `speed` of them in each real one. Practice runs on a quick clock: a GPU's
    time, its cost, the limit and every wait of a session go by the one clock they are given."""

    def __init__(self, speed: float = 1) -> None:
        self._speed = speed

    def now(self) -> float:
        """Seconds since some moment before."""
        return time.clock_gettime(ALWAYS) * self._speed

    def wait(self, seconds: float, until: Event) -> bool:
        """Block for so many seconds, or less when `until` is set by then. Says whether it is."""
        return until.wait(seconds / self._speed)

    def at(self, moment: float, call: Callable[[], object]) -> Callable[[], None]:
        """Have `call` called, on another thread, once it is `moment`. What is given back takes that
        back. It may be too late for it: a call that is on its way still comes."""
        off = Event()

        def watch() -> None:
            # Looked at each second: a wait stands still while the computer sleeps.
            while (left := moment - self.now()) > 0:
                if off.wait(min(left / self._speed, 1)):
                    return
            if not off.is_set():
                call()

        Thread(target=watch, name="alarm", daemon=True).start()
        return off.set

    def after(self, moment: datetime, seconds: float) -> datetime:
        """What time of day it is so many seconds after another."""
        return moment + timedelta(seconds=seconds / self._speed)

    def since(self, moment: datetime) -> float:
        """The seconds since a time of day, also one before this process began."""
        return (datetime.now(UTC) - moment).total_seconds() * self._speed
