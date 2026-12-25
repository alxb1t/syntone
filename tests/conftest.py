import os
from collections.abc import Iterator
from pathlib import Path

import pytest

from copies import copy_project
from fake_runpod import KEY, FakeRunPod
from syntone.gpu.runpod import RunPodGpu

pytest.register_assert_rewrite("gpu_contract")  # its asserts are to say what was wrong, too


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
    monkeypatch.setenv("HOME", str(place))  # gpunit writes a ledger there
    for name in ("HTTPS_PROXY", "https_proxy"):  # nothing reaches the real one, by mistake either
        monkeypatch.setenv(name, "http://127.0.0.1:9")
    for name in ("NO_PROXY", "no_proxy"):
        monkeypatch.setenv(name, "127.0.0.1")
    with FakeRunPod(place / "fake") as fake:
        monkeypatch.setenv("PATH", f"{fake.tools}{os.pathsep}{os.environ['PATH']}")
        yield fake


@pytest.fixture
def folder(tmp_path_factory: pytest.TempPathFactory) -> Path:
    return tmp_path_factory.mktemp("music")


@pytest.fixture
def gpu(runpod: FakeRunPod, folder: Path) -> Iterator[RunPodGpu]:
    gpu = RunPodGpu(KEY, folder, may_rent=True, api=runpod.url)
    yield gpu
    runpod.faults.unconfirmed_releases = 0
    gpu.release()
