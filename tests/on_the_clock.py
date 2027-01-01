"""The real GPU's code on a clock that jumps, for the scenarios of a session: against the fake
RunPod all happens in a moment, and here each action takes on the clock what a real one takes."""

from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from pathlib import Path
from threading import Event

from clocks import JumpingClock
from fake_runpod import KEY, FakeRunPod
from other_process import wait_until
from syntone.gpu import Offer, Order, Rental, Step
from syntone.gpu.pretend import PRACTICE
from syntone.gpu.runpod import RunPodGpu


class OnTheClock:
    """What goes wrong goes wrong at the fake RunPod, or in the model on the GPU."""

    def __init__(
        self,
        runpod: FakeRunPod,
        folder: Path,
        clock: JumpingClock,
        *,
        tries_without_stock: float = 0,
        fails_on: int | None = None,
        stalls_on: int | None = None,
        unconfirmed_releases: int = 0,
    ) -> None:
        self._gpu = RunPodGpu(KEY, folder, may_rent=True, api=runpod.url, clock=clock.now)
        self._runpod = runpod
        self._clock = clock
        self._tries_without_stock = tries_without_stock
        self._prompts = {fails_on: "cannot be made", stalls_on: "takes a minute"}
        self._ordered = 0
        self._ends = 0.0  # when the rental that is there does; 0 is none
        self._released = Event()  # of the rental that is there
        runpod.faults.unconfirmed_releases = unconfirmed_releases

    def offers(self) -> list[Offer]:
        return self._gpu.offers()

    def rent(
        self, highest_price: float, limit: float, report: Callable[[Step, Rental], None]
    ) -> Rental:
        for card in self._runpod.cards.values():
            card.in_stock = self._tries_without_stock <= 0
        self._tries_without_stock -= 1
        self._released = Event()
        takes = {Step.STARTING: PRACTICE.starting, Step.LOADING: PRACTICE.loading}

        def on_the_clock(step: Step, rental: Rental) -> None:
            if step == Step.STARTING:
                self._ends = self._clock.now() + rental.lasts
            report(step, rental)
            self._clock.wait(takes[step], until=self._released)

        return self._gpu.rent(highest_price, limit, on_the_clock)

    def make(self, order: Order) -> None:
        self._ordered += 1
        prompt = self._prompts.get(self._ordered)
        takes = order.length * PRACTICE.making
        order = replace(order, prompt=prompt or order.prompt, length=min(order.length, 10))
        if prompt != "takes a minute":
            self._clock.wait(takes, until=self._released)
            return self._gpu.make(order)
        with ThreadPoolExecutor() as threads:
            making = threads.submit(self._gpu.make, order)
            wait_until(lambda: self._runpod.busy)
            self._clock.wait(self._ends - self._clock.now(), until=self._released)
            return making.result(30)

    def copy(self, id: str, to: Path) -> None:
        self._clock.wait(PRACTICE.copying, until=self._released)
        self._gpu.copy(id, to)

    def release(self, *, lost: bool = False) -> None:
        self._released.set()
        if self._ends:
            self._clock.wait(PRACTICE.releasing, until=Event())
        self._gpu.release(lost=lost)
        self._ends = 0
