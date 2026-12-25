"""The pretend GPU keeps every promise of the GPU interface."""

from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from pathlib import Path
from threading import Event

import numpy as np
import pytest

from clocks import JumpingClock
from gpu_contract import LIMIT, ORDER, GpuContract, NewGpu, rent
from syntone.gpu import NotReleased, NotRented, Rental, Step
from syntone.gpu.pretend import PRACTICE, PretendGpu, Takes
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
        clock = JumpingClock()
        gpu = PretendGpu(clock=clock)
        rental = rent(gpu)
        assert rental.lasts == pytest.approx(3600)  # $0.25 at $0.25 an hour

        clock.time += 3599
        gpu.make(ORDER)
        clock.time += 1
        with pytest.raises(NotRented):
            gpu.copy(ORDER.id, tmp_path / "track.flac")
        with pytest.raises(NotReleased):  # only a release confirms it
            rent(gpu)
        gpu.release()

    def test_in_practice_each_action_takes_as_long_as_on_a_real_gpu(self, tmp_path: Path) -> None:
        clock = JumpingClock()
        gpu = PretendGpu(takes=PRACTICE, clock=clock)
        began = clock.time
        at: list[tuple[str, float]] = []

        def note(done: str) -> None:
            at.append((done, clock.time - began))

        gpu.rent(1, LIMIT, lambda step, _: note(step))
        note("rented")
        gpu.make(replace(ORDER, length=300))
        note("made")
        gpu.copy(ORDER.id, tmp_path / "track.flac")
        note("copied")
        gpu.release()
        note("released")

        assert at == [
            ("starting", 0),
            ("loading the models", 120),
            ("rented", 300),
            ("made", 360),
            ("copied", 365),
            ("released", 370),
        ]

    def test_a_release_ends_what_would_still_take_long(self) -> None:
        gpu = PretendGpu(takes=Takes(starting=3600))
        starting = Event()
        with ThreadPoolExecutor() as threads:
            renting = threads.submit(gpu.rent, 1, LIMIT, lambda *_: starting.set())
            assert starting.wait(5)
            gpu.release()
            assert isinstance(renting.exception(5), NotRented)
