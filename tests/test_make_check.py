"""`make check` answers green or red. It is run on copies of the project, never on the project."""

import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

PROJECT = Path(__file__).parents[1]

# What the `make check` that runs these tests hands down, and its copies must not see.
INHERITED = {
    "MAKEFLAGS",
    "MAKELEVEL",
    "MFLAGS",
    "PYTEST_ADDOPTS",
    "UV_PROJECT_ENVIRONMENT",
    "VIRTUAL_ENV",
}

# One fault for each step that reads the code: the file that holds it, and what is in it.
FAULTS = {
    "format": ("src/syntone/fault_format.py", "x  =  1\n"),
    "lint": ("src/syntone/fault_lint.py", "import os\n"),
    "types": ("src/syntone/fault_types.py", 'x: int = "one"\n'),
    "tests": ("tests/test_fault.py", "def test_fails() -> None:\n    assert 1 + 1 == 3\n"),
}


@pytest.fixture
def copy(tmp_path: Path) -> Path:
    """The project as a fresh clone has it, with one passing test in place of its own tests.

    Its own tests include this file, which would call itself without end.
    """
    listed = subprocess.run(
        ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
        cwd=PROJECT,
        capture_output=True,
        text=True,
        check=True,
    )
    for name in filter(None, listed.stdout.split("\0")):
        source = PROJECT / name
        if name.startswith("tests/") or not source.is_file():
            continue
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(source, tmp_path / name)
    (tmp_path / "tests").mkdir()
    (tmp_path / "tests/test_passes.py").write_text("def test_passes() -> None:\n    pass\n")
    return tmp_path


def make_check(copy: Path) -> tuple[int, str | None, str]:
    """Run `make check`: its exit code, the step it stopped at, and all it printed."""
    environment = {name: value for name, value in os.environ.items() if name not in INHERITED}
    run = subprocess.run(
        ["make", "check"],
        cwd=copy,
        env=environment | {"LC_ALL": "C"},
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    stopped = re.search(r"\*\*\* \[(?:.*: )?([\w-]+)\] Error", run.stdout)
    return run.returncode, stopped and stopped[1], run.stdout


def outdate_the_lock_file(copy: Path) -> None:
    project = copy / "pyproject.toml"
    changed = re.sub(r'^version = ".*"', 'version = "99.0.0"', project.read_text(), flags=re.M)
    project.write_text(changed)


def test_a_clean_copy_is_green(copy: Path) -> None:
    code, step, output = make_check(copy)

    assert (code, step) == (0, None), output
    assert "1 passed" in output


@pytest.mark.parametrize("step", FAULTS)
def test_one_fault_is_red_at_its_step(copy: Path, step: str) -> None:
    file, fault = FAULTS[step]
    (copy / file).write_text(fault)

    code, stopped_at, output = make_check(copy)

    assert code != 0, output
    assert stopped_at == step, output
    assert (copy / file).read_text() == fault, "make check changed the file"


def test_an_outdated_lock_file_is_red_and_left_as_it_is(copy: Path) -> None:
    outdated = (copy / "uv.lock").read_text()
    outdate_the_lock_file(copy)

    code, stopped_at, output = make_check(copy)

    assert code != 0, output
    assert stopped_at == "lock", output
    assert (copy / "uv.lock").read_text() == outdated, "make check changed the lock file"


def test_with_every_fault_at_once_the_steps_stop_in_their_order(copy: Path) -> None:
    project = (copy / "pyproject.toml").read_text()
    outdate_the_lock_file(copy)
    for file, fault in FAULTS.values():
        (copy / file).write_text(fault)

    stops = [make_check(copy)[1]]
    (copy / "pyproject.toml").write_text(project)
    for step in ("format", "lint", "types", "tests"):
        stops.append(make_check(copy)[1])
        (copy / FAULTS[step][0]).unlink()

    assert stops == ["lock", "format", "lint", "types", "tests"]
    assert make_check(copy)[0] == 0


def test_a_copy_leaves_the_environment_of_the_project_alone(
    copy: Path, tmp_path_factory: pytest.TempPathFactory, monkeypatch: pytest.MonkeyPatch
) -> None:
    environment = tmp_path_factory.mktemp("project") / "venv"
    monkeypatch.setenv("UV_PROJECT_ENVIRONMENT", str(environment))

    code, _, output = make_check(copy)

    assert code == 0, output
    assert not environment.exists(), "the copy was installed into the environment of the project"
