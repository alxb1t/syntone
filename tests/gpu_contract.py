"""What each GPU behind `syntone.gpu` has to do. The tests of one are a subclass with `new_gpu`."""

from pathlib import Path
from typing import Protocol

import pytest

from syntone.gpu import Gpu, Order, Rental, Step
from syntone.measure import measure

ORDER = Order(id="20260301-090000-electronic", prompt="soft kick", tempo=120, length=12, seed=7)
LIMIT = 0.25  # dollars


class NewGpu(Protocol):
    """Makes a GPU for one test, with nothing rented yet."""

    def __call__(self, *, in_stock: bool = True, unconfirmed_releases: int = 0) -> Gpu:
        """`unconfirmed_releases`: how many times a release fails before one is confirmed."""
        ...


def rent(gpu: Gpu, limit: float = LIMIT) -> Rental:
    return gpu.rent(gpu.offers()[0].price, limit, lambda *_: None)


class GpuContract:
    @pytest.fixture
    def new_gpu(self) -> NewGpu:
        raise NotImplementedError

    def test_a_run_gives_a_track_that_can_be_measured_and_ends_released(
        self, new_gpu: NewGpu, tmp_path: Path
    ) -> None:
        gpu = new_gpu()
        offer = next(offer for offer in gpu.offers() if offer.in_stock)
        steps: list[tuple[Step, Rental]] = []

        rental = gpu.rent(offer.price, LIMIT, lambda *step: steps.append(step))
        gpu.make(ORDER)
        gpu.copy(ORDER.id, tmp_path / "track.flac")
        gpu.release()

        assert steps == [(Step.STARTING, rental), (Step.LOADING, rental)]
        assert rental.gpu and rental.model
        assert 0 < rental.price <= offer.price
        assert 0 < rental.lasts <= LIMIT / rental.price * 3600
        assert [file.name for file in tmp_path.iterdir()] == ["track.flac"]
        measured = measure(tmp_path / "track.flac", ORDER.tempo)
        assert measured.sample_rate == 48_000
        assert measured.length == pytest.approx(ORDER.length, abs=1)
        assert measured.tempo == pytest.approx(ORDER.tempo, rel=0.01)
