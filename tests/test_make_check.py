"""`make check` answers green or red. It is run on copies of the project, never on the project."""

import json
import os
import re
import shutil
import signal
import subprocess
from pathlib import Path

import pytest

from copies import PASSING_TESTS, clean_environment

STEPS = [
    *("lock", "web-lock", "format", "lint", "types"),
    *("web-packages", "web-format", "web-lint", "web-types"),
    *("web-tests", "web-build", "web-browser", "tests"),
]

# A fault for a step: the file that holds it, and what is in it. `web-packages` has none: it fetches
# what `web-lock` has checked. That of `lock` is a project file, and would be one for every step
# that runs Python.
FAULTS = {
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

LIMIT = 300  # seconds, many times what a run takes


def make_check(
    copy: Path, *more: str, limit: float = LIMIT, **settings: str
) -> tuple[int, list[str], str]:
    """Run `make check`: its exit code, the steps that were red, and all it printed.

    Red or green, it must leave every file as it was that git holds or would take in. One that hangs
    is ended, with all that it has started.
    """

    def git(*command: str) -> str:
        run = ["git", "-c", "core.excludesFile=", *command]
        return subprocess.run(run, cwd=copy, capture_output=True, text=True, check=True).stdout

    git("init", "--quiet")
    (copy / ".git/info/exclude").write_text("web/node_modules\n")  # a link here, not a folder
    git("add", "--all")
    with subprocess.Popen(
        ["make", "check", *more],
        cwd=copy,
        env=clean_environment() | settings,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        start_new_session=True,
    ) as run:
        try:
            output, _ = run.communicate(timeout=limit)
        except BaseException as wrong:
            os.killpg(run.pid, signal.SIGKILL)
            if not isinstance(wrong, subprocess.TimeoutExpired):
                raise
            output, _ = run.communicate()
            pytest.fail(f"make check was not over after {limit} seconds:\n{output}")
    changed = git("diff", "--name-only") + git("ls-files", "--others", "--exclude-standard")
    assert changed == "", f"make check changed files:\n{changed}\n{output}"
    return run.returncode, re.findall(r"\*\*\* \[(?:.*: )?([\w-]+)\] Error", output), output


@pytest.fixture
def small_copy(copy: Path) -> Path:
    """A copy whose web app is one line: the steps are the same, and most of their time would
    go into reading the pages."""
    for folder in ("web/src", "web/browser"):
        shutil.rmtree(copy / folder)
        (copy / folder).mkdir()
    (copy / "web/src/main.tsx").write_text("document.title = 'syntone';\n")
    (copy / "web/src/browser-stubs.ts").write_text("export {};\n")  # `vite.config.ts` names it
    for name, test in PASSING_TESTS.items():
        (copy / name).write_text(test)
    return copy


# The real tools. Each of these runs takes seconds, so there are no more than these.


def test_a_clean_copy_is_green_and_leaves_the_environment_of_the_project_alone(
    small_copy: Path, tmp_path_factory: pytest.TempPathFactory, monkeypatch: pytest.MonkeyPatch
) -> None:
    environment = tmp_path_factory.mktemp("project") / "venv"
    monkeypatch.setenv("UV_PROJECT_ENVIRONMENT", str(environment))

    code, red, output = make_check(small_copy)

    assert (code, red) == (0, []), output
    # The three kinds of tests each ran the one test they have.
    for ran in (r"Tests +1 passed", r"Running 1 test", r"collected 1 item"):
        assert re.search(ran, output), output
    assert not environment.exists(), "the copy was installed into the environment of the project"


def test_each_step_finds_its_own_fault(small_copy: Path) -> None:
    """In one run, which does not stop at the first."""
    for name, content in FAULTS.values():
        (small_copy / name).write_text(content)
    packages = json.loads((small_copy / "web/package.json").read_text())
    packages["dependencies"]["react"] = "^1.0.0"  # the lock file has another
    (small_copy / "web/package.json").write_text(json.dumps(packages, indent=2) + "\n")

    code, red, output = make_check(small_copy, "--keep-going")

    assert code != 0, output
    assert red == [step for step in STEPS if step in {"web-lock", *FAULTS}], output


def test_a_lock_file_that_does_not_fit_the_project_is_red_and_ends_it(small_copy: Path) -> None:
    project = small_copy / "pyproject.toml"
    project.write_text(
        re.sub(r'^version = ".*"', 'version = "99.0.0"', project.read_text(), flags=re.M)
    )

    code, red, output = make_check(small_copy)

    assert code != 0, output
    assert red == ["lock"], output


# Tools that do nothing but say that they were started: a run takes no time.

OLDER = "an older lock file"


class StandIns:
    """In the place of uv and npm, in a copy whose packages are those of an older lock file."""

    def __init__(self, copy: Path, place: Path) -> None:
        self.copy = copy
        packages = copy / "web/node_modules"
        if packages.is_symlink():  # the project's own, which must stay
            packages.unlink()
        packages.mkdir()
        self.fetched = packages / ".fetched"
        self.fetched.write_text(OLDER)
        self.seen = place / "seen"
        self._tools = place / "tools"
        self._tools.mkdir()
        for name in ("uv", "npm"):
            (self._tools / name).write_text(
                "#!/bin/sh\n"
                'sleep "${HANGS:-0}"\n'
                f'echo "$SYNTONE_RENT,$RUNPOD_API_KEY {name} $*" >> "{self.seen}"\n'
                f'[ $(wc -l < "{self.seen}") -ne "${{RED:-0}}" ]\n'
            )
            (self._tools / name).chmod(0o755)

    def check(self, limit: float = LIMIT, **settings: str) -> tuple[list[str], list[str]]:
        """Run `make check` with them. With `RED=3` the third one fails, and with `HANGS=3` each
        takes so many seconds before it says anything. Gives the steps that were red, and a line for
        each start: the switch and the key that it had, and its command."""
        self.seen.write_text("")
        path = f"{self._tools}{os.pathsep}{os.environ['PATH']}"
        code, red, output = make_check(self.copy, limit=limit, **settings, PATH=path)
        assert (code == 0) == (red == []), output
        return red, self.seen.read_text().splitlines()


@pytest.fixture
def stand_ins(copy: Path, tmp_path: Path) -> StandIns:
    return StandIns(copy, tmp_path)


def test_the_steps_run_in_their_order_and_none_after_the_first_red_one(
    stand_ins: StandIns,
) -> None:
    """Each starts one tool."""
    for number, step in enumerate(STEPS, 1):
        stand_ins.fetched.write_text(OLDER)
        red, started = stand_ins.check(RED=str(number))

        assert red == [step]
        assert len(started) == number, started


def test_packages_are_fetched_when_they_are_not_the_ones_of_the_lock_file(
    stand_ins: StandIns,
) -> None:
    def fetches() -> list[str]:
        return [line for line in stand_ins.check()[1] if line.endswith("npm --prefix web ci")]

    stand_ins.check(RED=str(STEPS.index("web-packages") + 1))
    assert stand_ins.fetched.read_text() == OLDER  # they have not come

    assert len(fetches()) == 1
    assert stand_ins.fetched.read_text() == (stand_ins.copy / "web/package-lock.json").read_text()
    assert fetches() == []


def test_no_step_can_rent_whatever_the_operator_has_set(stand_ins: StandIns) -> None:
    """Each step starts its programs without the switch and without the key."""
    (stand_ins.copy / ".env").write_text("SYNTONE_RENT=1\nRUNPOD_API_KEY=a-key\n")

    red, started = stand_ins.check(SYNTONE_RENT="1", RUNPOD_API_KEY="a-key")

    assert red == []
    assert [line.split(" ")[0] for line in started] == ["0,"] * len(STEPS)


def test_a_run_that_hangs_is_ended_with_all_that_it_has_started(stand_ins: StandIns) -> None:
    with pytest.raises(pytest.fail.Exception, match="was not over after 1 seconds"):
        stand_ins.check(limit=1, HANGS="20")

    assert stand_ins.seen.read_text() == "", "a tool went on after that"
