"""The real GPU, against a RunPod that is only faked. gpunit between them is the real one."""

import os
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from pathlib import Path

import pytest

from fake_runpod import KEY, Card, FakeRunPod
from gpu_contract import LIMIT, ORDER, GpuContract, NewGpu, rent
from syntone.gpu import CannotRent, GpuFailed, NoStock, NotReleased, NotRented, Offer
from syntone.gpu.runpod import CONNECTING, IMAGE, RunPodGpu

A4500, A5000, ADA = "NVIDIA RTX A4500", "NVIDIA RTX A5000", "NVIDIA RTX 4000 Ada Generation"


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
    gpu = RunPodGpu(KEY, folder, api=runpod.url)
    yield gpu
    runpod.faults.unconfirmed_releases = 0
    gpu.release()


def test_the_offers_are_the_three_gpus_with_their_price_and_stock_now(
    runpod: FakeRunPod, gpu: RunPodGpu
) -> None:
    runpod.cards[A5000].in_stock = False
    assert gpu.offers() == [
        Offer(A4500, 0.25, True),
        Offer(A5000, 0.27, False),
        Offer(ADA, 0.28, True),
    ]

    runpod.cards[A4500] = Card(0.31, 20, in_stock=False)
    assert gpu.offers()[0] == Offer(A4500, 0.31, False)


def test_a_gpu_that_runpod_has_no_more_is_not_offered(runpod: FakeRunPod, gpu: RunPodGpu) -> None:
    del runpod.cards[A4500]
    assert [offer.gpu for offer in gpu.offers()] == [A5000, ADA]


def test_without_an_answer_with_prices_nothing_can_be_rented(
    runpod: FakeRunPod, tmp_path: Path
) -> None:
    with pytest.raises(CannotRent, match="does not accept the key") as refused:
        RunPodGpu("another-key", tmp_path, api=runpod.url).offers()
    assert "another-key" not in str(refused.value)

    with pytest.raises(CannotRent, match="RunPod is not reached"):
        RunPodGpu(KEY, tmp_path, api="http://127.0.0.1:9/v2").offers()


class TestRunPodGpu(GpuContract):
    @pytest.fixture
    def new_gpu(self, runpod: FakeRunPod, gpu: RunPodGpu, folder: Path) -> NewGpu:
        def new_gpu(
            *, in_stock: bool = True, unconfirmed_releases: int = 0, rented_before: bool = False
        ) -> RunPodGpu:
            if rented_before:
                runpod.leave_behind(folder, IMAGE)
            for card in runpod.cards.values():
                card.in_stock = in_stock
            runpod.faults.unconfirmed_releases = unconfirmed_releases
            return gpu

        return new_gpu


def test_the_first_free_gpu_up_to_the_highest_price_is_rented_and_no_other(
    runpod: FakeRunPod, gpu: RunPodGpu
) -> None:
    runpod.cards[A4500].in_stock = False
    rental = gpu.rent(0.27, LIMIT, lambda *_: None)
    assert (rental.gpu, rental.price) == (A5000, 0.27)
    gpu.release()

    runpod.cards[A5000].in_stock = False  # the third is free, and too dear
    with pytest.raises(NoStock, match=r"No GPU up to \$0.27 an hour is free"):
        gpu.rent(0.27, LIMIT, lambda *_: None)
    assert len(runpod.created) == 1
    assert not runpod.pods


def test_the_gpu_stops_itself_before_the_dearest_that_may_be_taken_costs_more_than_the_limit(
    runpod: FakeRunPod, gpu: RunPodGpu
) -> None:
    rental = gpu.rent(0.28, LIMIT, lambda *_: None)

    stops_after = int(runpod.created[0].asked["env"]["GPUNIT_CEILING"])
    assert rental.gpu == A4500  # the cheapest
    assert rental.lasts == stops_after
    assert (CONNECTING + stops_after) / 3600 * 0.28 < LIMIT


def test_the_gpu_runs_the_pinned_image_where_the_driver_is_new_enough_for_it(
    runpod: FakeRunPod, gpu: RunPodGpu
) -> None:
    rent(gpu)

    asked = runpod.created[0].asked
    assert asked["image"] == IMAGE
    assert asked["gpu"]["minCudaVersion"] == "12.8"


def test_a_track_that_was_damaged_on_its_way_is_not_kept(
    runpod: FakeRunPod, gpu: RunPodGpu, tmp_path: Path
) -> None:
    rent(gpu)
    gpu.make(ORDER)
    on_the_gpu = runpod.created[0].folder / "1.flac"
    whole = on_the_gpu.read_bytes()
    on_the_gpu.write_bytes(whole[:-1] + bytes([whole[-1] ^ 1]))

    with pytest.raises(GpuFailed, match="damaged"):
        gpu.copy(ORDER.id, tmp_path / "track.flac")
    assert not list(tmp_path.iterdir())

    on_the_gpu.write_bytes(whole)
    gpu.copy(ORDER.id, tmp_path / "track.flac")
    assert (tmp_path / "track.flac").read_bytes() == whole


def test_a_model_that_does_not_load_says_why(runpod: FakeRunPod, gpu: RunPodGpu) -> None:
    runpod.faults.model_breaks = "there is no GPU here"
    with pytest.raises(GpuFailed, match="there is no GPU here"):
        rent(gpu)
    gpu.release()
    assert not runpod.pods


def test_a_track_that_the_model_cannot_make_says_why(gpu: RunPodGpu) -> None:
    rent(gpu)
    with pytest.raises(GpuFailed, match="ran out of memory"):
        gpu.make(replace(ORDER, prompt="cannot be made"))


def test_a_gpu_that_is_released_while_runpod_still_creates_it_does_not_stay(
    runpod: FakeRunPod, gpu: RunPodGpu
) -> None:
    runpod.faults.slow = 1
    with ThreadPoolExecutor() as threads:
        renting = threads.submit(rent, gpu)
        assert runpod.creating.wait(30)
        gpu.release()
        assert isinstance(renting.exception(30), NotRented)
    assert len(runpod.created) == 1
    assert not runpod.pods


def test_what_goes_wrong_before_a_gpu_is_rented_is_said_and_can_be_tried_again(
    runpod: FakeRunPod, gpu: RunPodGpu, tmp_path: Path
) -> None:
    runpod.faults.unread_lists = 1
    with pytest.raises(CannotRent, match="Try again later"):
        rent(gpu)
    assert not runpod.created
    rent(gpu)

    (tmp_path / "a file").touch()
    with pytest.raises(CannotRent, match="The music folder cannot be used"):
        rent(RunPodGpu(KEY, tmp_path / "a file", api=runpod.url))


def test_a_release_is_not_confirmed_until_runpod_has_listed_what_is_rented(
    runpod: FakeRunPod, folder: Path, gpu: RunPodGpu
) -> None:
    rent(gpu)
    runpod.faults.unread_lists = 1
    with pytest.raises(NotReleased):
        gpu.release()
    next_process = RunPodGpu(KEY, folder, api=runpod.url)
    with pytest.raises(NotReleased):
        rent(next_process)
    next_process.release()
    rent(next_process)
    next_process.release()
