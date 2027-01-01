"""Files that are never seen half written, and a folder that one process holds."""

import fcntl
import os
from collections.abc import Generator
from contextlib import contextmanager
from pathlib import Path


@contextmanager
def whole_file(to: Path, part: Path | None = None) -> Generator[Path]:
    """Gives the path to write to. The file appears at `to`, or replaces the one there, once all
    that is written inside is on the disk, and stays there when the power goes, as far as the drive
    keeps its word; when it fails, nothing is left of it.

    Only a process that is killed meanwhile leaves the half of it: at `part`, for the next one to
    remove, or else, and when that is on another disk, beside `to`."""
    if not part or part.parent.stat().st_dev != to.parent.stat().st_dev:
        part = to.with_name(f".{to.name}.part")
    try:
        yield part
        _flush(part)
        os.replace(part, to)
        _flush(to.parent)  # the new name
    finally:
        part.unlink(missing_ok=True)


def hold(folder: Path) -> bool:
    """Hold the folder until this process ends, however it does. Says whether that is so: not while
    another process holds it. It adds no file, and keeps nobody from using what is inside. Raises
    OSError where a folder cannot be locked, as on some network shares."""
    lock = os.open(folder, os.O_RDONLY)  # the system drops it with the process, so it stays open
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        os.close(lock)
        return False
    return True


def _flush(path: Path) -> None:
    """Wait until a file, or the names in a folder, are on the disk.

    On macOS `os.fsync` only hands them to the drive, which may keep them in its memory for a while;
    another call has the drive write them. Linux does not have it, nor need it."""
    full = getattr(fcntl, "F_FULLFSYNC", None)
    file = os.open(path, os.O_RDONLY)
    try:
        if full is not None:
            try:
                fcntl.fcntl(file, full)
                return
            except OSError:  # not every file system knows it, as on some network shares
                pass
        os.fsync(file)
    finally:
        os.close(file)
