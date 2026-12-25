"""What the music folder says about a rental to every process that uses it."""

import fcntl
import math
import os
import time
from pathlib import Path

from gpunit import log
from gpunit.state import Record, State

ASKING = 0.05  # seconds from one try to the next
DAY = 24 * 3600


def may_be_rented(folder: Path) -> bool:
    """Whether a GPU was rented and its release is not confirmed, by whatever process. gpunit writes
    `pending` before it asks for a pod and `pod` once it has one, and removes them after the end."""
    return any((folder / ".gpunit" / name).exists() for name in ("pending", "pod"))


class Files(State):
    """gpunit's own files there. A power cut can leave the one with the name of the pod so that it
    cannot be read. The name is not known then: gpunit releases every pod of ours that RunPod lists,
    and only then removes the file."""

    def read(self) -> Record | None:
        try:
            return super().read()
        except (OSError, ValueError, TypeError) as wrong:
            log.say(f"{self.pod} cannot be read: {wrong}")
            return None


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

    @property
    def stops(self) -> float:
        """The time by which the GPU that was rented last has stopped itself. When that is not
        known, it is a day from now."""
        try:
            return float(os.pread(self._file, 100, 0))
        except ValueError:
            return time.time() + DAY

    @stops.setter
    def stops(self, at: float) -> None:
        os.pwrite(self._file, f"{at:20.0f}\n".encode(), 0)  # as long as the one before
