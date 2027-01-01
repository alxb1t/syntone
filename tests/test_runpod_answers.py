"""An answer of RunPod that is cut, or late, or tells of a pod that nobody here knows: no GPU stays
rented unnoticed because of it, and no rental that is good ends."""

import json
import subprocess
import sys
import time
import traceback
from dataclasses import replace
from pathlib import Path
from typing import Any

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
    with pytest.raises(NotReleased, match="The GPU is not released: RunPod gave no answer."):
        gpu.release()
    assert may_be_rented(folder)

    runpod.faults.cut = ""
    gpu.release()
    assert not runpod.pods


def test_a_release_with_a_key_that_runpod_does_not_accept_says_so(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path
) -> None:
    """The key in `.env` was changed since the GPU was rented, and Syntone started again."""
    runpod.leave_behind(folder, IMAGE)
    changed = RunPodGpu("rpa_ANOTHER0KEY", folder, api=runpod.url)

    for _ in range(2):  # the helper stays, and is asked again
        with pytest.raises(
            NotReleased, match="The GPU is not released: RunPod does not accept the key."
        ):
            changed.release()
    assert runpod.pods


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
    started = time.monotonic()
    with pytest.raises(NotReleased, match="does not know.* Release again"):
        rent(gpu)
    assert time.monotonic() < started + 30
    assert len(runpod.created) == 1  # it is the one from before
    wait_until(lambda: not at_work(folder))

    with pytest.raises(NotReleased):  # until it is released
        rent(gpu)
    if next_process:
        gpu = RunPodGpu(KEY, folder, may_rent=True, api=runpod.url)
    gpu.release()
    assert not runpod.pods
    rent(gpu)
    gpu.release()


@pytest.mark.skipif(not Path("/dev/full").exists(), reason="this system has no full disk to give")
@pytest.mark.parametrize("full", [["pending"], ["pending", "log"], ["turn"]])
def test_a_pod_that_this_folder_does_not_know_is_released_also_when_the_disk_is_full(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, tmp_path: Path, full: list[str]
) -> None:
    files = folder / ".gpunit"
    files.mkdir()
    for name in full:  # `pending` cannot even be made
        (files / name).symlink_to("/no/such/folder/file" if name == "pending" else "/dev/full")
    runpod.leave_behind(tmp_path, IMAGE)
    with pytest.raises(NotReleased, match="does not know"):
        rent(gpu)
    assert may_be_rented(folder) == ("pending" not in full)  # what a later process knows
    runpod.faults.unconfirmed_releases = 1
    with pytest.raises(NotReleased):
        gpu.release()
    gpu.release()
    assert not runpod.pods


@pytest.mark.parametrize("moment", ["refused: a gpunit-syntone pod already exists", "Traceback"])
def test_a_release_just_when_a_pod_that_this_folder_does_not_know_is_found_deletes_it(
    runpod: FakeRunPod, folder: Path, tmp_path: Path, moment: str
) -> None:
    """The first moment is while gpunit has the signals, the other one after that."""
    runpod.leave_behind(tmp_path, IMAGE)
    (folder / ".gpunit").mkdir()
    known = {"folder": str(folder), "key": KEY, "api": runpod.url, "image": IMAGE}
    timings = {"settling": 30, "pause": 0.1, "keep_awake": False, "look_every": 30}
    asked = {"gpus": [next(iter(runpod.cards))], "max_hourly": 1, "ceiling_s": 600, "timeout_s": 60}
    task = known | timings | {"rent": asked, "free": [], "answer_by": time.monotonic() + 60}
    with subprocess.Popen(
        [sys.executable, Path(__file__).with_name("helper_at.py"), moment],
        stdin=subprocess.PIPE,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        text=True,
    ) as helper:
        try:
            assert helper.stdin
            assert helper.stderr
            print(json.dumps(task), file=helper.stdin, flush=True)
            assert any(moment in line for line in helper.stderr)
            helper.communicate("release\n", timeout=30)
        finally:
            helper.kill()
    assert not runpod.pods


def test_nobody_knows_when_a_pod_that_this_folder_does_not_know_stops_itself(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, tmp_path: Path
) -> None:
    """So a helper that is left alone with it does not give it up early."""
    (folder / ".gpunit").mkdir()
    Turn(folder).stops_in(-1)  # of a rental from before
    runpod.leave_behind(tmp_path, IMAGE)
    with pytest.raises(NotReleased):
        rent(gpu)
    assert Turn(folder).left > 3600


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
    runpod: FakeRunPod,
    gpu: RunPodGpu,
    without: dict[str, float],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("syntone.gpu.runpod.prices.KEPT", 0)
    first, second, *others = runpod.cards
    runpod.cards[first] = replace(runpod.cards[first], **without)
    assert [offer.gpu for offer in gpu.offers()] == [second, *others]
    assert rent(gpu).gpu == second

    for name in second, *others:
        runpod.cards[name] = replace(runpod.cards[name], **without)
    with pytest.raises(CannotRent, match="none of the GPUs"):
        gpu.offers()


@pytest.mark.parametrize(
    "said",
    [
        f"<html>Hello {KEY}</html>",
        {"html": 1},
        "[]",
        {"price": 0.25},
        {"price": {"secure": "a lot"}},
        {"price": {"secure": 0.25}, "dataCenters": [{"id": "EU-RO-1", "stock": "LOW"}]},
    ],
)
def test_prices_that_are_not_understood_are_told_as_that_and_what_came_is_kept(
    runpod: FakeRunPod, gpu: RunPodGpu, said: Any
) -> None:
    """Also when they are those of one GPU alone: else that one would be gone without a word."""
    first = next(iter(runpod.cards))
    runpod.cards[first] = replace(runpod.cards[first], said=said)
    with pytest.raises(CannotRent, match="does not understand what RunPod says") as wrong:
        gpu.offers()
    logged = "".join(traceback.format_exception(wrong.value))
    assert first in logged
    assert (said if isinstance(said, str) else json.dumps(said)).replace(KEY, "…") in logged
    assert KEY not in logged
