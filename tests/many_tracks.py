"""A library of many tracks with as many beats as real ones, and no audio, for the browser tests.

`python tests/many_tracks.py 500 <folder>` makes it.
"""

import json
import sys
from contextlib import closing
from dataclasses import replace
from datetime import timedelta
from pathlib import Path

from syntone.database import open_database, writing
from syntone.library import make_library, written
from syntone.names import name_for
from tracks import LANTERN, MEASURED, NOON


def fill(folder: Path, count: int) -> None:
    with make_library(folder) as library:
        categories = [category.name for category in library.categories()]
        moods = library.moods()
        library.add(replace(LANTERN, seed=count), MEASURED)
    beats = [_beats(first / 100) for first in range(50)]
    rows = [
        {
            "id": f"20260301-{i:06}-other",
            "name": name_for(i, ()),  # no two of these are the same, up to some 15,000
            "category": categories[i % 3],
            "mood": moods[i // 3 % 3],
            "made_at": written(NOON + timedelta(hours=i)),
            "seed": i,
            "tempo": 60 + i % 90,
            "length": 240 + i % 120,
            "beats": beats[i % 50],
        }
        for i in range(count)
    ]
    # Each `Library.add` reads all the names that are taken, and is safe on the disk by itself. For
    # 5,000 that takes 20 seconds. So these are copies of one track, written at once.
    with closing(open_database(folder / "syntone.db")) as database, writing(database):
        names = [
            name for (name,) in database.execute("SELECT name FROM pragma_table_info('tracks')")
        ]
        values = ", ".join(f":{name}" if name in rows[0] else name for name in names)
        database.executemany(
            f"INSERT INTO tracks ({', '.join(names)}) "
            f"SELECT {values} FROM tracks WHERE id = :copied",
            [row | {"copied": LANTERN.id} for row in rows],
        )
        database.execute("DELETE FROM tracks WHERE id = ?", (LANTERN.id,))
        database.execute(
            "INSERT INTO verdicts (track, liked, heard) "
            "SELECT id, 1, 1 FROM tracks WHERE seed % 5 = 0"
        )


def _beats(first: float) -> str:
    """Five minutes of them, as the database has them: about 5 KB."""
    return json.dumps([round(first + 0.4967 * i, 4) for i in range(600)])


if __name__ == "__main__":
    fill(Path(sys.argv[2]), int(sys.argv[1]))
