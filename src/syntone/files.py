"""Files that are never seen half written."""

import os
from collections.abc import Generator
from contextlib import contextmanager
from pathlib import Path


@contextmanager
def whole_file(to: Path) -> Generator[Path]:
    """Gives the path to write to. The file appears at `to`, or replaces the one there, once all
    that is written inside is on the disk, and stays there when the power goes; when it fails,
    nothing is left of it."""
    part = to.with_name(f".{to.name}.part")
    try:
        yield part
        _flush(part)
        os.replace(part, to)
        _flush(to.parent)  # the new name
    finally:
        part.unlink(missing_ok=True)


def _flush(path: Path) -> None:
    """Wait until a file, or the names in a folder, are on the disk."""
    file = os.open(path, os.O_RDONLY)
    try:
        os.fsync(file)
    finally:
        os.close(file)
