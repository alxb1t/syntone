"""What each GPU behind `syntone.gpu` has to do. The tests of one are a subclass with `new_gpu`."""

from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from pathlib import Path
from threading import Event
from typing import Protocol

import pytest

from syntone.gpu import (
    CannotRent,
    Gpu,
    GpuFailed,
    NoStock,
    NotReleased,
    NotRented,
    NotWritten,
    Order,
    Rental,
    Step,
)
from syntone.measure import measure

ORDER = Order(id="20260301-090000-electronic", prompt="soft kick", tempo=120, length=12, seed=7)
LIMIT = 0.25  # dollars


class NewGpu(Protocol):
    """Makes a GPU for one test, with nothing rented yet by this process."""

    def __call__(
        self, *, in_stock: bool = True, unconfirmed_releases: int = 0, rented_before: bool = False
    ) -> Gpu:
        """`unconfirmed_releases`: how many times a release fails before one is confirmed.
        `rented_before`: an earlier process rented a GPU, and its release was not confirmed."""
        ...


def will_last(gpu: Gpu, limit: float, highest_price: float) -> float:
    """The seconds that `offers` lets a rental last."""
    fitting = [offer for offer in gpu.offers() if offer.price <= highest_price]
    dearest = max(fitting, key=lambda offer: offer.price)
    return limit / (dearest.price + dearest.beside) * 3600 - dearest.kept


def rent(gpu: Gpu, highest_price: float | None = None, limit: float = LIMIT) -> Rental:
    """Up to the price of the first offer, unless another is given. Gives what was reported."""
    rentals: list[Rental] = []
    price = gpu.offers()[0].price if highest_price is None else highest_price
    gpu.rent(price, limit, lambda _, rental: rentals.append(rental))
    return rentals[-1]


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

        gpu.rent(offer.price, LIMIT, lambda *step: steps.append(step))
        gpu.make(ORDER)
        gpu.copy(ORDER.id, tmp_path / "track.flac")
        gpu.release()

        rental = steps[0][1]
        assert steps == [(Step.STARTING, rental), (Step.LOADING, rental)]
        assert rental.gpu and rental.model
        assert 0 < rental.price <= offer.price
        assert 0 < rental.lasts <= LIMIT / rental.price * 3600
        assert [file.name for file in tmp_path.iterdir()] == ["track.flac"]
        measured = measure(tmp_path / "track.flac", ORDER.tempo)
        assert measured.sample_rate == 48_000
        assert measured.length == pytest.approx(ORDER.length, abs=1)
        assert measured.tempo == pytest.approx(ORDER.tempo, rel=0.01)

    def test_how_long_a_rental_lasts_is_known_before_it(self, new_gpu: NewGpu) -> None:
        gpu = new_gpu()
        for limit, highest_price in ((LIMIT, 0.30), (1, 100), (1, gpu.offers()[0].price)):
            rental = rent(gpu, highest_price, limit)
            gpu.release()
            assert rental.lasts == pytest.approx(will_last(gpu, limit, highest_price), abs=1)

    def test_no_stock_is_an_answer_and_nothing_is_rented(self, new_gpu: NewGpu) -> None:
        gpu = new_gpu(in_stock=False)

        assert not any(offer.in_stock for offer in gpu.offers())
        for _ in range(2):  # it can be asked again at once
            with pytest.raises(NoStock):
                rent(gpu)
        gpu.release()

    def test_a_gpu_above_the_highest_price_is_not_rented(self, new_gpu: NewGpu) -> None:
        gpu = new_gpu()
        cheapest = min(offer.price for offer in gpu.offers())

        with pytest.raises(NoStock):
            gpu.rent(cheapest - 0.01, LIMIT, lambda *_: None)

    def test_a_limit_that_cannot_be_kept_is_refused(self, new_gpu: NewGpu) -> None:
        with pytest.raises(CannotRent):
            rent(new_gpu(), limit=0)

    def test_nothing_is_made_or_copied_before_renting_or_after_the_release(
        self, new_gpu: NewGpu, tmp_path: Path
    ) -> None:
        gpu = new_gpu()

        def nothing_works() -> None:
            with pytest.raises(NotRented):
                gpu.make(ORDER)
            with pytest.raises(NotRented):
                gpu.copy(ORDER.id, tmp_path / "track.flac")

        nothing_works()
        rent(gpu)
        gpu.make(ORDER)
        gpu.release()
        nothing_works()
        assert list(tmp_path.iterdir()) == []

    def test_a_release_that_is_not_confirmed_can_be_asked_again(self, new_gpu: NewGpu) -> None:
        gpu = new_gpu(unconfirmed_releases=2)
        rent(gpu)

        for _ in range(2):
            with pytest.raises(NotReleased):
                gpu.release()
            with pytest.raises(NotRented):
                gpu.make(ORDER)
            with pytest.raises(NotReleased):
                rent(gpu)
        gpu.release()

        rent(gpu)
        gpu.release()

    def test_one_gpu_is_rented_at_a_time(self, new_gpu: NewGpu) -> None:
        gpu = new_gpu()
        rent(gpu)

        with pytest.raises(NotReleased):
            rent(gpu)

        gpu.make(ORDER)  # the first one is still there
        gpu.release()

    def test_with_nothing_rented_a_release_is_confirmed(self, new_gpu: NewGpu) -> None:
        gpu = new_gpu()
        gpu.release()
        rent(gpu)
        gpu.release()
        gpu.release()

    def test_a_track_can_be_copied_again_over_what_is_there(
        self, new_gpu: NewGpu, tmp_path: Path
    ) -> None:
        gpu = new_gpu()
        rent(gpu)
        gpu.make(ORDER)
        (tmp_path / "again.flac").write_text("something else")

        gpu.copy(ORDER.id, tmp_path / "once.flac")
        gpu.copy(ORDER.id, tmp_path / "again.flac")
        gpu.release()

        assert (tmp_path / "again.flac").read_bytes() == (tmp_path / "once.flac").read_bytes()

    def test_a_copy_that_fails_leaves_the_file_that_was_there(
        self, new_gpu: NewGpu, tmp_path: Path
    ) -> None:
        gpu = new_gpu()
        rent(gpu)
        gpu.make(ORDER)
        (tmp_path / "track.flac").write_text("an older one")

        with pytest.raises(GpuFailed) as failed:
            gpu.copy("never-made", tmp_path / "track.flac")
        assert not isinstance(failed.value, NotWritten)  # the disk would have taken it
        with pytest.raises(GpuFailed):
            gpu.copy(ORDER.id, tmp_path / "no such folder" / "track.flac")
        gpu.release()

        assert [file.read_text() for file in tmp_path.iterdir()] == ["an older one"]

    def test_a_copy_that_this_computer_cannot_write_says_so(
        self, new_gpu: NewGpu, tmp_path: Path
    ) -> None:
        """The caller is to know that the next track would be lost in the same way."""
        gpu = new_gpu()
        rent(gpu)
        gpu.make(ORDER)

        with pytest.raises(NotWritten, match="cannot be written to this computer's disk: No such"):
            gpu.copy(ORDER.id, tmp_path / "no such folder" / "track.flac")
        gpu.release()

    def test_after_a_copy_that_failed_the_rental_goes_on(
        self, new_gpu: NewGpu, tmp_path: Path
    ) -> None:
        gpu = new_gpu()
        rent(gpu)
        gpu.make(ORDER)
        with pytest.raises(GpuFailed):
            gpu.copy(ORDER.id, tmp_path / "later" / "track.flac")

        gpu.make(replace(ORDER, id="20260301-090100-electronic"))
        (tmp_path / "later").mkdir()
        gpu.copy(ORDER.id, tmp_path / "later" / "track.flac")
        gpu.copy("20260301-090100-electronic", tmp_path / "later" / "next.flac")
        gpu.release()

        assert len(list((tmp_path / "later").iterdir())) == 2

    def test_the_rental_of_an_earlier_process_is_released_and_not_taken_up_again(
        self, new_gpu: NewGpu
    ) -> None:
        gpu = new_gpu(rented_before=True, unconfirmed_releases=1)

        with pytest.raises(NotReleased):
            rent(gpu)
        with pytest.raises(NotRented):
            gpu.make(ORDER)
        with pytest.raises(NotReleased):
            gpu.release()
        with pytest.raises(NotReleased):
            rent(gpu)
        gpu.release()

        rent(gpu)
        gpu.release()

    def test_for_a_rental_that_may_be_lost_the_provider_is_asked_and_what_it_has_is_released(
        self, new_gpu: NewGpu
    ) -> None:
        """The caller knows of a rental, and cannot know what the GPU still knows of it."""
        gpu = new_gpu()
        gpu.release(lost=True)  # the provider has none
        rent(gpu)

        gpu.release(lost=True)

        with pytest.raises(NotRented):
            gpu.make(ORDER)
        rent(gpu)
        gpu.release()

    def test_a_release_ends_the_action_that_is_running(self, new_gpu: NewGpu) -> None:
        """The action may also have come to its end just before. After the release nothing works."""
        gpu = new_gpu()
        starting = Event()
        with ThreadPoolExecutor() as threads:
            renting = threads.submit(gpu.rent, 100, 1, lambda *_: starting.set())
            assert starting.wait(60)
            gpu.release()
            assert isinstance(renting.exception(60), NotRented | None)
            with pytest.raises(NotRented):
                gpu.make(ORDER)

            rent(gpu)
            making = threads.submit(gpu.make, ORDER)
            gpu.release()
            assert isinstance(making.exception(60), NotRented | None)
        with pytest.raises(NotRented):
            gpu.make(ORDER)
