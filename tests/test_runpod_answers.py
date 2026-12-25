"""An answer of RunPod that is cut, or late, or tells of a pod that nobody here knows: no GPU stays
rented unnoticed because of it, and no rental that is good ends."""

import json
import time
from dataclasses import replace
from pathlib import Path

import pytest

from fake_runpod import KEY, FakeRunPod
from gpu_contract import ORDER, rent
from other_process import helper_of, wait_until
from syntone.gpu import CannotRent, GpuFailed, NotReleased
from syntone.gpu.runpod import IMAGE, RunPodGpu
from syntone.gpu.runpod.turn import Turn, at_work, may_be_rented
from test_runpod_crash import comes_late, is_there

LISTS, LOGS = "GET /v2/pods?", "/logs?"


def test_a_gpu_that_comes_long_after_it_was_asked_for_without_an_answer_is_released(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path
) -> None:
    runpod.faults.unanswered = True
    runpod.at_a_create = lambda: comes_late(runpod, folder, began=3600)
    with pytest.raises(GpuFailed, match="got no answer"):
        rent(gpu)
    gpu.release()
    assert len(runpod.created) == 1
    assert not runpod.pods


def test_a_gpu_whose_name_was_cut_from_the_answer_is_released(
    runpod: FakeRunPod, gpu: RunPodGpu
) -> None:
    runpod.faults.cut = "POST /v2/pods"
    with pytest.raises(GpuFailed, match="got no answer"):
        rent(gpu)
    gpu.release()
    assert len(runpod.created) == 1
    assert not runpod.pods


@pytest.mark.parametrize("cut", [LISTS, "DELETE"])
def test_a_release_whose_answers_are_cut_is_not_confirmed(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, cut: str
) -> None:
    rent(gpu)
    runpod.faults.cut = cut
    runpod.faults.unconfirmed_releases = 1 if cut == "DELETE" else 0
    with pytest.raises(NotReleased):
        gpu.release()
    assert may_be_rented(folder)

    runpod.faults.cut = ""
    gpu.release()
    assert not runpod.pods


def test_a_log_of_the_gpu_that_is_cut_does_not_make_the_helper_deaf(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("syntone.gpu.runpod.RELEASING", 15)
    rent(gpu)
    helper = helper_of(folder)
    runpod.faults.cut = LOGS
    with pytest.raises(GpuFailed, match="ran out of memory"):
        gpu.make(replace(ORDER, prompt="cannot be made"))

    gpu.release()
    assert not runpod.pods
    assert not is_there(helper)


def test_a_log_of_the_gpu_that_is_cut_does_not_end_a_good_rental(
    runpod: FakeRunPod, gpu: RunPodGpu, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("syntone.gpu.runpod.LOOKING", 0.1)
    rent(gpu)
    runpod.faults.cut = LOGS
    runpod.heard.clear()
    wait_until(lambda: sum(LOGS in call for call in runpod.heard) >= 3)

    gpu.make(ORDER)
    gpu.copy(ORDER.id, tmp_path / "track.flac")
    assert len(runpod.pods) == 1


@pytest.mark.parametrize("next_process", [False, True])
@pytest.mark.parametrize("image", [IMAGE, f"{IMAGE.split('@')[0]}:older", ""])
def test_a_pod_of_ours_that_this_folder_does_not_know_is_told_of_and_the_next_release_deletes_it(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, tmp_path: Path, image: str, next_process: bool
) -> None:
    runpod.leave_behind(tmp_path, image)
    with pytest.raises(NotReleased, match="does not know.* Release again"):
        rent(gpu)
    assert len(runpod.created) == 1  # it is the one from before
    assert not at_work(folder)

    with pytest.raises(NotReleased):  # until it is released
        rent(gpu)
    (RunPodGpu(KEY, folder, api=runpod.url) if next_process else gpu).release()
    assert not runpod.pods
    rent(gpu)


def test_nobody_knows_when_a_pod_that_this_folder_does_not_know_stops_itself(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, tmp_path: Path
) -> None:
    """So a helper that is left alone with it does not give it up early."""
    (folder / ".gpunit").mkdir()
    Turn(folder).stops = time.time() - 1  # of a rental from before
    runpod.leave_behind(tmp_path, IMAGE)
    with pytest.raises(NotReleased):
        rent(gpu)
    assert Turn(folder).stops > time.time() + 3600


@pytest.mark.parametrize("pod", ["", '{"id": "po', "[]", '{"id": "pod-1"}'])
def test_a_file_about_the_rental_that_cannot_be_read_does_not_stop_the_release(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, pod: str
) -> None:
    """As a power cut can leave it. The name of the pod is not known then."""
    runpod.leave_behind(folder, IMAGE)
    record = folder / ".gpunit/pod"
    record.write_text(pod)
    runpod.faults.unread_lists = 1
    with pytest.raises(NotReleased):
        gpu.release()
    assert record.exists()  # something may be rented still
    with pytest.raises(NotReleased):
        rent(gpu)

    gpu.release()
    assert not runpod.pods
    assert not record.exists()
    rent(gpu)


def test_a_file_about_the_rental_that_can_be_read_is_not_taken_for_a_broken_one(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path
) -> None:
    """The pod that it names is deleted also when RunPod does not list it."""
    runpod.leave_behind(folder, IMAGE)
    record = folder / ".gpunit/pod"
    assert json.loads(record.read_text())["id"] == "pod-1"
    runpod.pods["pod-1"].asked["name"] = "renamed"
    gpu.release()
    assert not runpod.pods


@pytest.mark.parametrize("without", [{"price": 0}, {"price": -1}, {"priced": False}])
def test_a_gpu_without_a_price_is_not_offered_and_the_others_stay(
    runpod: FakeRunPod, gpu: RunPodGpu, without: dict[str, float]
) -> None:
    first, second, third, *_ = runpod.cards
    runpod.cards[first] = replace(runpod.cards[first], **without)
    assert [offer.gpu for offer in gpu.offers()] == [second, third]
    assert rent(gpu).gpu == second

    for name in second, third:
        runpod.cards[name] = replace(runpod.cards[name], **without)
    with pytest.raises(CannotRent, match="none of the GPUs"):
        gpu.offers()
