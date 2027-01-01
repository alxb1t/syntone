"""What the music folder says about a rental to every process that uses it."""

import fcntl
import math
import os
import time
from collections.abc import Callable
from pathlib import Path

from gpunit import log
from gpunit.state import Record, State, Window

from syntone.clock import ALWAYS

ASKING = 0.05  # seconds from one try to the next
DAY = 24 * 3600


def may_be_rented(folder: Path) -> bool:
    """Whether a GPU was rented and its release is not confirmed, by whatever process. gpunit writes
    `pending` before it asks for a pod and `pod` once it has one, and removes them after the end.

    False is no proof that none is: the folder can be gone with its disk. So a process that has
    known of a GPU goes by what it knows."""
    return any(os.path.exists(folder / ".gpunit" / name) for name in ("pending", "pod"))


class Files(State):
    """gpunit's own files there. A power cut can leave the one with the name of the pod so that it
    cannot be read, and the folder can be gone with its disk. The name is not known then: gpunit
    releases every pod of ours that RunPod lists, and only then removes the file.

    It removes them for a release that RunPod has confirmed. One that cannot be removed changes
    nothing of that: as long as it is there, the next release asks RunPod once more."""

    def read(self) -> Record | None:
        try:
            return super().read()
        except (OSError, ValueError, TypeError) as wrong:
            log.say(f"{self.pod} cannot be read: {wrong}")
            return None

    def window(self) -> Window | None:
        return None  # a disk for several sessions, which Syntone never rents

    def clear_pending(self) -> None:
        self._clear(super().clear_pending)

    def clear_session(self) -> None:
        self._clear(super().clear_session)

    def _clear(self, clear: Callable[[], None]) -> None:
        try:
            clear()
        except OSError as wrong:
            log.say(f"a file of a rental that is over cannot be removed: {wrong}")


def at_work(folder: Path) -> bool:
    """Whether a helper rents, holds or releases a GPU now, by whatever process it was started."""
    try:
        file = os.open(folder / ".gpunit/turn", os.O_RDONLY)
    except OSError:
        return False
    try:
        fcntl.flock(file, fcntl.LOCK_SH | fcntl.LOCK_NB)
    except BlockingIOError:
        return True
    finally:
        os.close(file)
    return False


class Turn:
    """Of all helpers in a music folder, only the one that has the turn works on gpunit's files and
    asks RunPod for something. It loses the turn with its end, whatever that is."""

    def __init__(self, folder: Path) -> None:
        # Python closes it in the programs that are started: they never keep the turn.
        self._file = os.open(folder / ".gpunit/turn", os.O_RDWR | os.O_CREAT, 0o600)
        self._stops = time.clock_gettime(ALWAYS) + DAY  # for when the file does not say it

    def take(self, seconds: float = math.inf) -> bool:
        """Wait for it, this long at most. Who has it keeps it."""
        end = time.monotonic() + seconds
        while True:
            try:
                fcntl.flock(self._file, fcntl.LOCK_EX | fcntl.LOCK_NB)
                return True
            except BlockingIOError:
                if time.monotonic() >= end:
                    return False
            time.sleep(ASKING)

    def give(self) -> None:
        fcntl.flock(self._file, fcntl.LOCK_UN)

    def stops_in(self, seconds: float) -> None:
        """Note that the GPU that is rented now has stopped itself after so many seconds."""
        now = time.clock_gettime(ALWAYS)
        self._stops = now + seconds
        # The last is when it was noted, rounded down: a clock that shows less has begun anew.
        noted = f"{time.time() + seconds:20.0f} {now + seconds:20.0f} {math.floor(now):20d}\n"
        os.pwrite(self._file, noted.encode(), 0)  # as long as the one before

    @property
    def left(self) -> float:
        """The seconds until the GPU that was rented last has stopped itself: none, or fewer, once
        it has. When the file does not say it, what was noted here last counts, or else a day from
        when this helper began.

        They are counted on the clock that goes on while this computer sleeps, which nobody sets:
        a time of day that is set forward in the middle of a rental ends no try to release. That
        clock begins anew when the computer starts. Then, and for what an older Syntone has noted,
        the time of day counts."""
        now = time.clock_gettime(ALWAYS)
        try:
            of_day, *on_the_clock = map(float, os.pread(self._file, 100, 0).split())
        except (OSError, ValueError):
            return self._stops - now
        if len(on_the_clock) == 2 and now >= on_the_clock[1]:
            return on_the_clock[0] - now
        return of_day - time.time()


class NoTurn(Turn):
    """For a helper that releases and can have no file for its turn. It waits for no other one: two
    that release at once do no harm."""

    def __init__(self) -> None:
        self._stops = time.clock_gettime(ALWAYS) + DAY

    def take(self, seconds: float = math.inf) -> bool:
        return True

    def give(self) -> None:
        pass

    def stops_in(self, seconds: float) -> None:
        self._stops = time.clock_gettime(ALWAYS) + seconds

    @property
    def left(self) -> float:
        return self._stops - time.clock_gettime(ALWAYS)
