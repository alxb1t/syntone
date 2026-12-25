import os
import re
import sys
from collections.abc import Iterator
from pathlib import Path
from types import SimpleNamespace

import pytest

from copies import copy_project
from fake_runpod import KEY, FakeRunPod
from syntone.gpu import GpuError
from syntone.gpu.runpod import RunPodGpu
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
    monkeypatch.setenv("HOME", str(place))  # gpunit writes a ledger there
    for name in ("HTTPS_PROXY", "https_proxy"):  # nothing reaches the real one, by mistake either
        monkeypatch.setenv(name, "http://127.0.0.1:9")
    for name in ("NO_PROXY", "no_proxy"):
        monkeypatch.setenv(name, "127.0.0.1")
    with FakeRunPod(place / "fake") as fake:
        monkeypatch.setenv("PATH", f"{fake.tools}{os.pathsep}{os.environ['PATH']}")
        yield fake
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
