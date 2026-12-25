from pathlib import Path

import pytest

from copies import copy_project

pytest.register_assert_rewrite(
    "gpu_contract", "session_scenarios"
)  # their asserts are to say what was wrong, too


@pytest.fixture
def copy(tmp_path: Path) -> Path:
    """A copy of the project, as a fresh clone has it."""
    target = tmp_path / "project"
    target.mkdir()
    copy_project(target)
    return target
