"""Files that are never seen half written."""

import os
from collections.abc import Generator
from contextlib import contextmanager
from pathlib import Path


@contextmanager
def whole_file(to: Path) -> Generator[Path]:
    """Gives the path to write to. The file appears at `to`, or replaces the one there, once all
    that is written inside is there; when it fails, nothing is left of it."""
    part = to.with_name(f".{to.name}.part")
    try:
        yield part
        os.replace(part, to)
    finally:
        part.unlink(missing_ok=True)
