"""The pretend GPU keeps every promise of the GPU interface."""

from pathlib import Path

import numpy as np
import pytest

from gpu_contract import LIMIT, ORDER, GpuContract, NewGpu, rent
from syntone.gpu import NotReleased, NotRented, Rental, Step
from syntone.gpu.pretend import PretendGpu
from syntone.synth import SAMPLE_RATE


class TestPretendGpu(GpuContract):
    @pytest.fixture
    def new_gpu(self) -> NewGpu:
        return PretendGpu

    def test_a_release_while_it_starts_or_makes_a_track_ends_that(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """Released on the same thread, as no caller may do it: so the moment is certain."""
        gpu = PretendGpu()
        steps: list[Step] = []

        def released_at_once(step: Step, _: Rental) -> None:
            steps.append(step)
            gpu.release()

        with pytest.raises(NotRented):
            gpu.rent(1, LIMIT, released_at_once)
        assert steps == [Step.STARTING]

        def synthesised_while_released(*_: object, **__: object) -> np.ndarray:
            gpu.release()
            rent(gpu)  # the next rental does not get the track of the one before
            return np.zeros((SAMPLE_RATE, 2))

        rent(gpu)
        monkeypatch.setattr("syntone.synth.synthesise", synthesised_while_released)
        with pytest.raises(NotRented):
            gpu.make(ORDER)

    def test_it_stops_itself_once_the_limit_is_spent(self, tmp_path: Path) -> None:
        now = 1000.0
        gpu = PretendGpu(clock=lambda: now)
        rental = rent(gpu)
        assert rental.lasts == pytest.approx(3600)  # $0.25 at $0.25 an hour

        now += 3599
        gpu.make(ORDER)
        now += 1
        with pytest.raises(NotRented):
            gpu.copy(ORDER.id, tmp_path / "track.flac")
        with pytest.raises(NotReleased):  # only a release confirms it
            rent(gpu)
        gpu.release()
