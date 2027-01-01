"""The music folder is gone while a GPU is rented: its disk is pulled, or it is moved or deleted.

Then no file says that a GPU is rented. A release still counts only once RunPod has confirmed it.
"""

import errno
import json
import os
import signal
import subprocess
import sys
from collections.abc import Callable, Iterator
from pathlib import Path

import pytest

from fake_runpod import KEY, FakeRunPod
from gpu_contract import rent
from other_process import OtherServer, helper_of, wait_until
from syntone.gpu import GpuFailed, NotReleased
from syntone.gpu.runpod import IMAGE, RunPodGpu
from syntone.gpu.runpod.turn import DAY, Turn, may_be_rented


@pytest.fixture
def folder(tmp_path: Path) -> Path:
    folder = tmp_path / "music"
    folder.mkdir()
    return folder


@pytest.fixture
def server(runpod: FakeRunPod, gpu: RunPodGpu, folder: Path) -> Iterator[OtherServer]:
    """With the same music folder as `gpu`. It does not outlive the test."""
    server = OtherServer(folder, runpod.url, PAUSE=0.1)
    yield server
    server.end()


def pulled(folder: Path) -> Path:
    """Where the folder is now."""
    return folder.rename(folder.with_name("elsewhere"))


def a_file_in_its_place(folder: Path) -> None:
    pulled(folder)
    folder.write_text("no folder, and none can be made")


def test_a_release_that_runpod_refuses_is_not_confirmed_while_the_folder_is_gone(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path
) -> None:
    rent(gpu)
    pulled(folder)
    runpod.faults.unconfirmed_releases = 2  # by gpunit's own try, and by the next one
    for _ in range(2):
        with pytest.raises(NotReleased, match="RunPod answered 500"):
            gpu.release()
    assert runpod.pods

    gpu.release()
    assert not runpod.pods


def test_a_release_is_tried_on_when_the_folder_goes_after_a_try(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path
) -> None:
    rent(gpu)
    runpod.faults.unconfirmed_releases = 1
    with pytest.raises(NotReleased):
        gpu.release()
    pulled(folder)

    gpu.release()

    assert not runpod.pods


def test_a_release_by_a_new_process_is_tried_on_when_the_folder_goes_after_a_try(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path
) -> None:
    runpod.leave_behind(folder, IMAGE)
    runpod.faults.unconfirmed_releases = 1
    with pytest.raises(NotReleased):
        gpu.release()
    pulled(folder)

    gpu.release()

    assert not runpod.pods


def test_a_helper_left_alone_without_the_folder_releases_until_it_is_confirmed(
    runpod: FakeRunPod, server: OtherServer, folder: Path
) -> None:
    server.do("rent")
    pulled(folder)
    runpod.faults.unconfirmed_releases = 3

    server.end(signal.SIGKILL)

    wait_until(lambda: not runpod.pods)
    assert runpod.deletes == 4


@pytest.mark.parametrize("goes", [pulled, a_file_in_its_place])
def test_a_new_helper_releases_the_gpu_without_the_folder(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, goes: Callable[[Path], object]
) -> None:
    """The one that rented it was killed."""
    rent(gpu)
    helper = helper_of(folder)
    goes(folder)
    os.kill(helper, signal.SIGKILL)
    wait_until(lambda: gpu._helper and gpu._helper.over)
    runpod.faults.unconfirmed_releases = 1
    with pytest.raises(NotReleased, match="RunPod answered 500"):
        gpu.release()

    gpu.release()

    assert not runpod.pods


@pytest.mark.parametrize("lost", [True, False])
def test_a_helper_that_cannot_have_the_file_with_the_turn_releases_all_the_same(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, lost: bool
) -> None:
    """As on a full disk that has none yet."""
    runpod.leave_behind(folder.parent if lost else folder, IMAGE)
    (folder / ".gpunit/turn").mkdir(parents=True)

    gpu.release(lost=lost)

    assert not runpod.pods


def test_a_file_that_cannot_be_removed_does_not_undo_what_runpod_has_confirmed(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path
) -> None:
    """As on a disk that can only be read. The next start asks RunPod once more."""
    runpod.leave_behind(folder.parent, IMAGE)
    pending = folder / ".gpunit/pending"
    pending.mkdir(parents=True)
    os.utime(pending, (0, 0))

    gpu.release()

    assert not runpod.pods
    assert may_be_rented(folder)


def test_a_helper_left_alone_goes_on_when_the_disk_fails_under_its_files(
    runpod: FakeRunPod, folder: Path
) -> None:
    """A disk that is pulled can leave files open that answer everything with an error."""
    runpod.leave_behind(folder, IMAGE)
    Turn(folder).stops_in(3600)
    runpod.faults.unconfirmed_releases = 3
    known = {"folder": str(folder), "key": KEY, "api": runpod.url, "image": IMAGE}
    timings = {"settling": 30, "pause": 0.1, "keep_awake": False}

    helper = subprocess.run(
        [sys.executable, Path(__file__).with_name("helper_pulled.py")],
        input=json.dumps(known | timings) + "\n",
        capture_output=True,
        text=True,
        timeout=60,
        check=True,
    )

    assert helper.stdout.splitlines()[-1] == '{"released": true}'
    assert runpod.deletes == 4
    assert not runpod.pods


def test_the_stop_time_that_a_helper_has_noted_counts_when_its_file_cannot_be_read(
    folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (folder / ".gpunit").mkdir()
    turn = Turn(folder)
    assert turn.left == pytest.approx(DAY, abs=60)  # it says nothing yet
    turn.stops_in(3600)

    monkeypatch.setattr(os, "pread", lambda *_: fails())

    assert turn.left == pytest.approx(3600, abs=60)


def fails() -> None:
    raise OSError(errno.EIO, "Input/output error")


def test_what_could_not_be_asked_for_is_not_forgotten_with_the_folder(
    runpod: FakeRunPod, folder: Path
) -> None:
    runpod.leave_behind(folder, IMAGE)
    gpu = RunPodGpu("", folder, api=runpod.url)
    with pytest.raises(NotReleased, match="There is no RunPod key"):
        gpu.release()
    pulled(folder)
    with pytest.raises(NotReleased, match="There is no RunPod key"):
        gpu.release()


def test_a_gpu_that_comes_late_is_waited_for_without_the_folder(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path
) -> None:
    """RunPod gave no answer to the request for it, and its list does not have it at once."""

    def goes() -> None:
        pulled(folder)
        runpod.listed.clear()
        runpod.listed.wait(30)

    runpod.faults.unanswered = True
    runpod.at_a_create = goes
    with pytest.raises(GpuFailed, match="got no answer"):
        rent(gpu)

    gpu.release()

    assert len(runpod.created) == 1
    assert not runpod.pods


def test_when_the_same_folder_is_back_the_next_start_releases_the_gpu(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path
) -> None:
    rent(gpu)
    helper, elsewhere = helper_of(folder), pulled(folder)
    runpod.faults.unconfirmed_releases = 1
    with pytest.raises(NotReleased):
        gpu.release()
    os.kill(helper, signal.SIGKILL)
    wait_until(lambda: gpu._helper and gpu._helper.over)
    elsewhere.rename(folder)

    RunPodGpu(KEY, folder, api=runpod.url).release()

    assert not runpod.pods


def test_where_nothing_was_rented_runpod_is_not_needed_though_the_folder_is_gone(
    runpod: FakeRunPod, folder: Path
) -> None:
    gpu = RunPodGpu("", folder, api=runpod.url)
    gpu.release()
    pulled(folder)
    gpu.release()
    assert not runpod.heard
    assert not folder.exists()
