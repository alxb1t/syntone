"""The names of the files hold on a Mac, where `Audition` and `audition` are the same name."""

import subprocess
from collections import defaultdict
from pathlib import Path

REPO = Path(__file__).parent.parent


def test_no_two_names_differ_only_in_their_case() -> None:
    listed = subprocess.run(
        ["git", "ls-files"], cwd=REPO, capture_output=True, text=True, check=True
    )
    same = defaultdict(set)
    for name in listed.stdout.splitlines():
        # An import leaves the ending of a script out.
        imported = name.removesuffix(".tsx").removesuffix(".ts")
        same[imported.lower()].add(imported)

    assert [sorted(names) for names in same.values() if len(names) > 1] == []
