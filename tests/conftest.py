import os
import re
import sys
from collections.abc import Iterator
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

from copies import copy_project
from fake_runpod import KEY, FakeRunPod
from syntone.gpu import GpuError
from syntone.gpu.runpod import RunPodGpu
from syntone.gpu.runpod.helper import Helper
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
def runpod(
    tmp_path_factory: pytest.TempPathFactory, monkeypatch: pytest.MonkeyPatch
) -> Iterator[FakeRunPod]:
    place = tmp_path_factory.mktemp("runpod")
    failures: list[GpuError] = []
    monkeypatch.setattr(GpuError, "__init__", lambda failure, *_: failures.append(failure))
    helpers: list[Helper] = []
    begin = Helper.__init__

    def kept(helper: Helper, *asked: Any) -> None:
        begin(helper, *asked)
        helpers.append(helper)

    monkeypatch.setattr(Helper, "__init__", kept)
    with FakeRunPod(place / "fake") as fake:
        for name, value in fake.environment.items():  # nothing reaches the real one, by mistake
            monkeypatch.setenv(name, value)
        yield fake
        for helper in helpers:  # one whose GPU was never released would go on asking for hours
            helper._process.kill()
            helper.ended(30)
    for failure in failures:  # Make shows it as it is
        assert re.fullmatch(r"[A-Z][^\n]*[^.]\.", str(failure)), failure


@pytest.fixture
def folder(tmp_path_factory: pytest.TempPathFactory) -> Path:
    return tmp_path_factory.mktemp("music")


@pytest.fixture
def gpu(runpod: FakeRunPod, folder: Path) -> Iterator[RunPodGpu]:
    gpu = RunPodGpu(KEY, folder, may_rent=True, api=runpod.url)
    yield gpu
    runpod.faults.unconfirmed_releases = 0
    gpu.release()


@pytest.fixture
def measured_at_once(monkeypatch: pytest.MonkeyPatch) -> SimpleNamespace:
    """In place of `syntone.measure`, for tests that are not about it: each track is as it was asked
    for. The real one loads librosa for seconds, and serves one process at a time."""

    def measure(audio: Path, asked_tempo: float) -> Measurement:
        audio.stat()  # one that is not there cannot be measured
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
