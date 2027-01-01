"""The scenarios of the Make page, listed in `.factory/iterations/03-make-pretend.md`, with the code
for the real GPU against the fake RunPod. The app that quits mid-batch is in
`test_runpod_crash.py`."""

from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from pathlib import Path

import pytest
import soundfile

from fake_runpod import KEY, FakeRunPod
from gpu_contract import LIMIT, ORDER, rent
from other_process import wait_until
from syntone.gpu import GpuFailed, NoStock, NotReleased, NotRented, Order, Step
from syntone.gpu.runpod import RunPodGpu

BATCH = [
    replace(ORDER, id=f"20260301-09000{number}-electronic", seed=number) for number in (1, 2, 3)
]

# The GPU makes it for longer than any test takes.
LONG = replace(ORDER, id="20260301-090009-electronic", prompt="takes a minute")


def make(gpu: RunPodGpu, orders: list[Order], music: Path) -> None:
    for order in orders:
        gpu.make(order)
        gpu.copy(order.id, music / f"{order.id}.flac")


def whole(music: Path) -> list[str]:
    """The ids of the tracks there. Each can be read to its end, and nothing else is there."""
    for file in music.iterdir():
        audio, rate = soundfile.read(file)
        assert len(audio) / rate == pytest.approx(ORDER.length, abs=1)
    return sorted(file.stem for file in music.iterdir())


def test_a_normal_run(runpod: FakeRunPod, gpu: RunPodGpu, tmp_path: Path) -> None:
    steps: list[Step] = []
    gpu.rent(0.30, LIMIT, lambda step, _: steps.append(step))
    make(gpu, BATCH, tmp_path)
    gpu.release()

    assert steps == [Step.STARTING, Step.LOADING]
    assert whole(tmp_path) == [order.id for order in BATCH]
    assert len(runpod.created) == 1
    assert not runpod.pods


def test_no_stock_then_a_gpu(runpod: FakeRunPod, gpu: RunPodGpu, tmp_path: Path) -> None:
    runpod.sell_out()
    for _ in range(2):
        assert not any(offer.in_stock for offer in gpu.offers())
        with pytest.raises(NoStock):
            rent(gpu)

    *_, last = gpu.offers()
    runpod.cards[last.gpu].in_stock = True
    assert gpu.rent(last.price, 1, lambda *_: None).gpu == last.gpu
    make(gpu, BATCH[:1], tmp_path)
    gpu.release()
    assert whole(tmp_path) == [BATCH[0].id]
    assert not runpod.pods


def test_no_stock_given_up(runpod: FakeRunPod, gpu: RunPodGpu) -> None:
    runpod.sell_out()
    with pytest.raises(NoStock):
        rent(gpu)
    gpu.release()
    assert not runpod.created


def test_a_failure_on_a_middle_track(runpod: FakeRunPod, gpu: RunPodGpu, tmp_path: Path) -> None:
    first, middle, last = BATCH
    rent(gpu)
    make(gpu, [first], tmp_path)
    with pytest.raises(GpuFailed, match="ran out of memory"):
        make(gpu, [replace(middle, prompt="cannot be made")], tmp_path)
    gpu.release()
    assert whole(tmp_path) == [first.id]
    assert not runpod.pods

    rent(gpu)  # the missing ones
    make(gpu, [middle, last], tmp_path)
    gpu.release()
    assert whole(tmp_path) == [order.id for order in BATCH]
    assert not runpod.pods


def test_stop_now(runpod: FakeRunPod, gpu: RunPodGpu, tmp_path: Path) -> None:
    rent(gpu)
    make(gpu, BATCH[:1], tmp_path)
    with ThreadPoolExecutor() as threads:
        making = threads.submit(gpu.make, LONG)
        wait_until(lambda: runpod.busy)
        gpu.release()
        assert not runpod.pods
        assert isinstance(making.exception(5), NotRented)
    assert whole(tmp_path) == [BATCH[0].id]


def test_the_spend_limit_reached(runpod: FakeRunPod, folder: Path, tmp_path: Path) -> None:
    passed = 0.0
    gpu = RunPodGpu(KEY, folder, may_rent=True, api=runpod.url, clock=lambda: passed)
    rental = rent(gpu)
    passed = rental.lasts - 1
    make(gpu, BATCH[:1], tmp_path)
    with ThreadPoolExecutor() as threads:
        making = threads.submit(gpu.make, LONG)
        wait_until(lambda: runpod.busy)
        assert making.running()
        passed = rental.lasts
        assert isinstance(making.exception(5), NotRented)
    with pytest.raises(NotRented, match="the limit is spent"):
        gpu.make(BATCH[2])
    gpu.release()
    assert whole(tmp_path) == [BATCH[0].id]
    assert not runpod.pods


def test_a_release_that_fails_once(runpod: FakeRunPod, gpu: RunPodGpu, tmp_path: Path) -> None:
    rent(gpu)
    make(gpu, BATCH[:1], tmp_path)
    runpod.faults.unconfirmed_releases = 1
    with pytest.raises(NotReleased, match="The GPU is not released: RunPod answered 500."):
        gpu.release()
    assert runpod.pods

    gpu.release()
    assert not runpod.pods
    assert whole(tmp_path) == [BATCH[0].id]
