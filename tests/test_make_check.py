"""`make check` answers green or red. It is run on copies of the project, never on the project."""

import json
import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from copies import PASSING_TESTS, PROJECT, clean_environment

# The steps in their order, and one fault for each: the file that holds it, and what is in it.
# `web-packages` has none: it fetches what `web-lock` has checked.
FAULTS = {
    "lock": ("pyproject.toml", ""),
    "web-lock": ("web/package.json", ""),
    "format": ("src/syntone/fault_format.py", "x  =  1\n"),
    "lint": ("src/syntone/fault_lint.py", "import os\n"),
    "types": ("src/syntone/fault_types.py", 'x: int = "one"\n'),
    "web-format": ("web/src/faultFormat.ts", "export const x  =  1;\n"),
    "web-lint": ("web/src/faultLint.ts", "export const x: any = 1;\n"),
    "web-types": ("web/src/faultTypes.ts", "export const x: number = 'one';\n"),
    "web-tests": (
        "web/src/fault.test.ts",
        "import { expect, test } from 'vitest';\n\n"
        "test('fails', () => {\n  expect(1 + 1).toBe(3);\n});\n",
    ),
    "web-build": (
        "web/index.html",
        '<!doctype html>\n<script type="module" src="/src/nowhere.ts"></script>\n',
    ),
    "web-browser": (
        "web/browser/fault.spec.ts",
        "import { expect, test } from '@playwright/test';\n\n"
        "test('fails', () => {\n  expect(1 + 1).toBe(3);\n});\n",
    ),
    "tests": ("tests/test_fault.py", "def test_fails() -> None:\n    assert 1 + 1 == 3\n"),
}


def fault(step: str) -> tuple[str, str]:
    """The fault of a step. For the lock files it is a project file that they no longer fit."""
    name, content = FAULTS[step]
    if step == "lock":
        project = (PROJECT / name).read_text()
        content = re.sub(r'^version = ".*"', 'version = "99.0.0"', project, flags=re.M)
    if step == "web-lock":
        project = json.loads((PROJECT / name).read_text())
        project["dependencies"]["react"] = "^1.0.0"
        content = json.dumps(project, indent=2) + "\n"
    return name, content


def make_check(copy: Path) -> tuple[int, str | None, str]:
    """Run `make check`: its exit code, the step it stopped at, and all it printed.

    Red or green, it must leave every file as it was that git holds or would take in.
    """

    def git(*command: str) -> str:
        run = ["git", "-c", "core.excludesFile=", *command]
        return subprocess.run(run, cwd=copy, capture_output=True, text=True, check=True).stdout

    git("init", "--quiet")
    (copy / ".git/info/exclude").write_text("web/node_modules\n")  # a link here, not a folder
    git("add", "--all")
    run = subprocess.run(
        ["make", "check"],
        cwd=copy,
        env=clean_environment(),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    changed = git("diff", "--name-only") + git("ls-files", "--others", "--exclude-standard")
    assert changed == "", f"make check changed files:\n{changed}\n{run.stdout}"
    stopped = re.search(r"\*\*\* \[(?:.*: )?([\w-]+)\] Error", run.stdout)
    return run.returncode, stopped and stopped[1], run.stdout


def test_a_clean_copy_is_green_and_leaves_the_environment_of_the_project_alone(
    copy: Path, tmp_path_factory: pytest.TempPathFactory, monkeypatch: pytest.MonkeyPatch
) -> None:
    environment = tmp_path_factory.mktemp("project") / "venv"
    monkeypatch.setenv("UV_PROJECT_ENVIRONMENT", str(environment))

    code, step, output = make_check(copy)

    assert (code, step) == (0, None), output
    # The three kinds of tests each ran the one test they have.
    for ran in (r"Tests +1 passed", r"Running 1 test", r"collected 1 item"):
        assert re.search(ran, output), output
    assert not environment.exists(), "the copy was installed into the environment of the project"


@pytest.fixture
def small_copy(copy: Path) -> Path:
    """A copy whose web app is one line: the steps are the same, and most of their time went into
    reading the pages, once for each fault."""
    for folder in ("web/src", "web/browser"):
        shutil.rmtree(copy / folder)
        (copy / folder).mkdir()
    (copy / "web/src/main.tsx").write_text("document.title = 'syntone';\n")
    (copy / "web/src/browser-stubs.ts").write_text("export {};\n")  # `vite.config.ts` names it
    for name, test in PASSING_TESTS.items():
        (copy / name).write_text(test)
    return copy


@pytest.mark.parametrize("step", FAULTS)
def test_a_fault_is_red_at_its_own_step_before_the_later_steps_run(
    small_copy: Path, step: str
) -> None:
    """With a fault for every later step too: it stops at the first of them."""
    steps = list(FAULTS)
    for faulty in steps[steps.index(step) :]:
        name, content = fault(faulty)
        (small_copy / name).write_text(content)

    code, stopped_at, output = make_check(small_copy)

    assert code != 0, output
    assert stopped_at == step, output


def test_packages_that_are_not_the_ones_of_the_lock_file_are_fetched_again(copy: Path) -> None:
    packages = copy / "web/node_modules"
    if packages.is_symlink():  # the project's own, which must stay
        packages.unlink()
    (packages / "react").mkdir(parents=True)
    (packages / ".fetched").write_text("an older lock file")
    name, content = fault("web-format")  # the first step that uses them; the rest need not run
    (copy / name).write_text(content)

    _, stopped_at, output = make_check(copy)

    assert stopped_at == "web-format", output
    assert (packages / "react/index.js").is_file()


def test_no_step_can_rent_whatever_the_operator_has_set(copy: Path, tmp_path: Path) -> None:
    """Each step starts its programs without the switch and without the key."""
    tools, seen = tmp_path / "tools", tmp_path / "seen"
    tools.mkdir()
    for name in ("uv", "npm", "cmp"):
        (tools / name).write_text(f'#!/bin/sh\necho "$SYNTONE_RENT,$RUNPOD_API_KEY" >> {seen}\n')
        (tools / name).chmod(0o755)
    renting = {"SYNTONE_RENT": "1", "RUNPOD_API_KEY": "a-key"}
    (copy / ".env").write_text("SYNTONE_RENT=1\nRUNPOD_API_KEY=a-key\n")
    path = f"{tools}{os.pathsep}{os.environ['PATH']}"

    subprocess.run(
        ["make", "check"], cwd=copy, env=clean_environment() | renting | {"PATH": path}, check=True
    )

    assert seen.read_text().splitlines() == ["0,"] * len(FAULTS | {"web-packages": ""})
