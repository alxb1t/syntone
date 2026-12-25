"""A library of 500 tracks with as many beats as real ones, and no audio, for the browser tests.

`python tests/five_hundred.py <folder>` makes it.
"""

import sys
from dataclasses import replace
from datetime import timedelta
from pathlib import Path

from syntone.library import open_library
from tracks import MEASURED, NOON, another

BEATS = tuple(round(0.2064 + 0.4967 * i, 4) for i in range(600))  # five minutes of them


def fill(folder: Path) -> None:
    with open_library(folder) as library:
        categories = [category.name for category in library.categories()]
        moods = library.moods()
        for i in range(500):
            new = another(
                i,
                id=f"20260301-{i:06}-other",
                category=categories[i % 3],
                mood=moods[i // 3 % 3],
                made_at=NOON + timedelta(hours=i),
            )
            measured = replace(MEASURED, tempo=60 + i % 90, length=240 + i % 120, beats=BEATS)
            library.add(new, measured, liked=i % 5 == 0)


if __name__ == "__main__":
    fill(Path(sys.argv[1]))
