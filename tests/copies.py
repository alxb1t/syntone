"""Copies of the project, for tests that run its `make` commands and must not touch it."""

import os
import shutil
import subprocess
from pathlib import Path

PROJECT = Path(__file__).parents[1]

# What the `make check` that runs these tests hands down, and its copies must not see.
INHERITED = {
    "MAKEFLAGS",
    "MAKELEVEL",
    "MFLAGS",
    "PYTEST_ADDOPTS",
    "PYTEST_XDIST_TESTRUNUID",
    "PYTEST_XDIST_WORKER",
    "PYTEST_XDIST_WORKER_COUNT",
    "UV_PROJECT_ENVIRONMENT",
    "VIRTUAL_ENV",
}

# One passing test of each kind, in place of the project's own: a copy that ran the tests which make
# copies would never end. It keeps the copies fast, too.
PASSING_TESTS = {
    "tests/test_passes.py": "def test_passes() -> None:\n    pass\n",
    "web/src/passes.test.ts": (
        "import { expect, test } from 'vitest';\n\n"
        "test('passes', () => {\n  expect(1 + 1).toBe(2);\n});\n"
    ),
    "web/browser/passes.spec.ts": (
        "import { expect, test } from '@playwright/test';\n\n"
        "test('passes', () => {\n  expect(1 + 1).toBe(2);\n});\n"
    ),
}


def project_files() -> list[str]:
    """Every file of the project that is in git, or would be with `git add`."""
    listed = subprocess.run(
        ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
        cwd=PROJECT,
        capture_output=True,
        text=True,
        check=True,
    )
    return [name for name in listed.stdout.split("\0") if name and (PROJECT / name).is_file()]


def copy_project(target: Path) -> None:
    """The project as a fresh clone has it, with PASSING_TESTS for tests and the web's packages."""
    for name in project_files():
        if name.startswith("tests/") or name.endswith((".test.ts", ".test.tsx", ".spec.ts")):
            continue
        (target / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(PROJECT / name, target / name)
    for name, test in PASSING_TESTS.items():
        (target / name).parent.mkdir(parents=True, exist_ok=True)
        (target / name).write_text(test)
    # 200 MB that `make` fetches when they are not there or not the ones of the lock file.
    packages = PROJECT / "web/node_modules"
    if packages.is_dir():
        (target / "web/node_modules").symlink_to(packages)


def clean_environment() -> dict[str, str]:
    """For a command in a copy: its output is plain English, to be read by a test.

    pytest starts no workers there: a copy has one test, and is itself run by a worker. An app
    that is started there can rent nothing, whatever is set here.
    """
    kept = {name: value for name, value in os.environ.items() if name not in INHERITED}
    kept |= {"SYNTONE_RENT": "0", "RUNPOD_API_KEY": ""}
    return kept | {"LC_ALL": "C", "NO_COLOR": "1", "PYTEST_XDIST_AUTO_NUM_WORKERS": "0"}
