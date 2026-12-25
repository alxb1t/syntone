import os
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

from copies import copy_project
from syntone.library import Measurement

# The tests run on every core already. numpy reads it when it is first loaded, here and in each
# process that a test starts.
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")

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


@pytest.fixture
def measured_at_once(monkeypatch: pytest.MonkeyPatch) -> SimpleNamespace:
    """In place of `syntone.measure`, for tests that are not about it: each track is as it was asked
    for. The real one loads librosa for seconds, and serves one process at a time."""

    def measure(_: Path, asked_tempo: float) -> Measurement:
        return Measurement(
            length=10,
            sample_rate=48_000,
            loudness=-16,
            tempo=asked_tempo,
            first_beat=0,
            beats=(0,),
            beat_fit=0,
        )

    module = SimpleNamespace(measure=measure)
    monkeypatch.setitem(sys.modules, "syntone.measure", module)
    return module
