"""The pretend GPU keeps every promise of the GPU interface."""

import re
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from math import inf
from pathlib import Path
from threading import Event

import numpy as np
import pytest

from clocks import JumpingClock
from gpu_contract import LIMIT, ORDER, GpuContract, NewGpu, rent
from syntone.gpu import Gpu, GpuFailed, NoStock, NotReleased, NotRented, Rental, Step
from syntone.gpu.pretend import PRACTICE, SCENARIOS, PretendGpu, Scenario, Takes
from syntone.synth import SAMPLE_RATE


class PlaysItOnce(PretendGpu):
    """What its scenario says goes for one rental. The next ones have nothing wrong with them."""

    def rent(
        self, highest_price: float, limit: float, report: Callable[[Step, Rental], None]
    ) -> Rental:
        rental = super().rent(highest_price, limit, report)
        self.play(Scenario())
        return rental


class TestPretendGpu(GpuContract):
    @pytest.fixture
    def new_gpu(self) -> NewGpu:
        def new_gpu(
            *, in_stock: bool = True, unconfirmed_releases: int = 0, rented_before: bool = False
        ) -> PretendGpu:
            scenario = Scenario(
                tries_without_stock=0 if in_stock else inf,
                unconfirmed_releases=unconfirmed_releases,
            )
            gpu = PlaysItOnce(scenario=scenario, rented_before=rented_before)
            if rented_before:  # that was the one rental
                gpu.play(Scenario())
            return gpu

        return new_gpu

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
        gpu = PretendGpu(clock=clock, scenario=Scenario(takes=PRACTICE))
        began = clock.time
        at: list[tuple[str, float]] = []

        def note(done: str) -> None:
            at.append((done, round(clock.time - began, 3)))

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
            ("loading the models", 300),
            ("rented", 360),
            ("made", 444),
            ("copied", 454),
            ("released", 459),
        ]

    def test_a_release_ends_what_would_still_take_long(self) -> None:
        gpu = PretendGpu(scenario=Scenario(takes=Takes(starting=3600)))
        starting = Event()
        with ThreadPoolExecutor() as threads:
            renting = threads.submit(gpu.rent, 1, LIMIT, lambda *_: starting.set())
            assert starting.wait(5)
            gpu.release()
            assert isinstance(renting.exception(5), NotRented)


class TestTheScenariosOfPractice:
    """What the pretend GPU plays is chosen while it is there. It plays that in each session."""

    def test_there_is_one_for_each_way_a_session_can_go(self) -> None:
        assert [scenario.name for scenario in SCENARIOS] == [
            "A normal run",
            "No stock, then a GPU",
            "No stock, given up",
            "A track fails",
            "Stop now",
            "The spend limit",
            "Quit mid-batch",
            "A release fails",
        ]
        assert all(scenario.says for scenario in SCENARIOS)

    def test_the_first_tries_can_find_no_stock(self) -> None:
        gpu = PretendGpu()
        gpu.play(Scenario(tries_without_stock=2))

        for _ in range(2):  # sessions
            for _ in range(2):  # tries
                assert not gpu.offers()[0].in_stock
                with pytest.raises(NoStock):
                    rent(gpu)
            assert gpu.offers()[0].in_stock
            rent(gpu)
            gpu.release()

    def test_giving_up_begins_the_scenario_anew(self) -> None:
        gpu = PretendGpu()
        gpu.play(Scenario(tries_without_stock=1))
        with pytest.raises(NoStock):
            rent(gpu)
        gpu.release()

        with pytest.raises(NoStock):
            rent(gpu)

    def test_one_of_the_tracks_can_fail(self) -> None:
        gpu = PretendGpu()
        gpu.play(Scenario(fails_on=2))

        for _ in range(2):
            rent(gpu)
            gpu.make(ORDER)
            with pytest.raises(GpuFailed, match="out of memory"):
                gpu.make(replace(ORDER, id="20260301-090100-electronic"))
            gpu.release()

    def test_one_of_the_tracks_can_take_until_the_limit(self) -> None:
        clock = JumpingClock()
        gpu = PretendGpu(clock=clock)
        gpu.play(Scenario(stalls_on=1))
        rental = rent(gpu)
        ends = clock.time + rental.lasts

        with pytest.raises(NotRented, match="limit"):
            gpu.make(ORDER)
        assert clock.time >= ends

    def test_the_first_releases_can_fail(self) -> None:
        gpu = PretendGpu()
        gpu.play(Scenario(unconfirmed_releases=1))

        for _ in range(2):
            gpu.release()  # nothing is rented
            rent(gpu)
            with pytest.raises(NotReleased):
                gpu.release()
            gpu.release()

    def test_what_an_earlier_process_rented_goes_as_the_one_that_the_gpu_is_made_with(self) -> None:
        clock = JumpingClock()
        slow = Scenario(takes=Takes(releasing=5), unconfirmed_releases=1)
        gpu = PretendGpu(clock=clock, scenario=slow, rented_before=True)
        began = clock.time
        gpu.play(Scenario())  # from the next rental on

        with pytest.raises(NotReleased):
            gpu.release()
        gpu.release()
        assert clock.time == began + 2 * 5

        rent(gpu)
        gpu.release()
        assert clock.time == began + 2 * 5


def test_the_times_that_the_interface_names_as_the_rule_are_those_of_practice() -> None:
    """Both are the times of the first real rental. Who sets a wait by the interface sets it by
    these."""
    (ready,) = re.findall(r"(\d+) as a rule", " ".join((Gpu.rent.__doc__ or "").split()))
    (made,) = re.findall(
        r"about (\d+) seconds for a track of 5 minutes", " ".join((Gpu.make.__doc__ or "").split())
    )

    assert int(ready) * 60 == PRACTICE.starting + PRACTICE.loading
    assert int(made) == pytest.approx(300 * PRACTICE.making, abs=1)
