"""A GPU that is only pretended: it costs nothing, and its tracks are synthesised.

Practice mode and the tests run on it."""

from collections.abc import Callable
from dataclasses import dataclass, field, replace
from io import BytesIO
from math import inf
from pathlib import Path
from threading import Event, Lock

from syntone.clock import Clock
from syntone.files import whole_file
from syntone.gpu import (
    CannotRent,
    GpuFailed,
    NoStock,
    NotReleased,
    NotRented,
    NotWritten,
    Offer,
    Order,
    Rental,
    Step,
)

NAME = "Pretend GPU"
PRICE = 0.25  # dollars an hour
STRETCH = 30.0  # seconds


@dataclass(frozen=True)
class Takes:
    """How long each action takes, in seconds on the clock."""

    starting: float = 0
    loading: float = 0
    making: float = 0  # for each second of the track
    copying: float = 0
    releasing: float = 0


AT_ONCE = Takes()
# As the first real rental did, on 2026-12-31: 6 minutes until it is ready, 85 seconds for a track
# of 5 minutes and 10 to copy it. The page's estimate counts the same: web/src/make/estimate.ts.
PRACTICE = Takes(starting=300, loading=60, making=0.28, copying=10, releasing=5)
UNHURRIED = replace(PRACTICE, making=1)  # there is time to press something


@dataclass(frozen=True, kw_only=True)
class Scenario:
    """How each session goes."""

    name: str = ""
    says: str = ""  # what will happen, and what the operator has to do for it
    takes: Takes = AT_ONCE
    tries_without_stock: float = 0
    fails_on: int | None = None  # the track that breaks it, from 1
    stalls_on: int | None = None  # the track that is never done
    unconfirmed_releases: int = 0


SCENARIOS = (
    Scenario(
        name="A normal run",
        says="Every track is made, and the GPU is released.",
        takes=PRACTICE,
    ),
    Scenario(
        name="No stock, then a GPU",
        says="The first 3 tries find no GPU, the fourth one does.",
        takes=PRACTICE,
        tries_without_stock=3,
    ),
    Scenario(
        name="No stock, given up",
        says="No try finds a GPU. Press Give up.",
        takes=PRACTICE,
        tries_without_stock=inf,
    ),
    Scenario(
        name="A track fails",
        says="The second track breaks the GPU. The first one is kept.",
        takes=PRACTICE,
        fails_on=2,
    ),
    Scenario(
        name="Stop now",
        says="Tracks take longer than usual. Press Stop now while one is made.",
        takes=UNHURRIED,
    ),
    Scenario(
        name="The spend limit",
        says="The second track is never done, until the limit ends the session: after about 20 "
        "seconds with a limit of $0.05, 2 minutes with $0.25.",
        takes=PRACTICE,
        stalls_on=2,
    ),
    Scenario(
        name="Quit mid-batch",
        says="Tracks take longer than usual. Press Ctrl-C in the terminal while one is made, then "
        "start practice again.",
        takes=UNHURRIED,
    ),
    Scenario(
        name="A release fails",
        says="At the end the release is not confirmed, 12 times. Syntone tries again by itself, "
        "after longer and longer pauses, until it is. With a limit of $0.05 that is spent before, "
        "and Make says so. Release again makes the next try come at once.",
        takes=PRACTICE,
        unconfirmed_releases=12,
    ),
)


@dataclass(eq=False)
class _Session:
    rental: Rental
    ends: float  # when it stops itself, on the clock
    scenario: Scenario
    # It makes no more tracks: a release was called, confirmed or not.
    released: Event = field(default_factory=Event)
    made: dict[str, bytes] = field(default_factory=dict)
    ordered: int = 0  # tracks


class PretendGpu:
    """It plays a `scenario`, on the `clock` that its rental's time passes on.

    `rented_before`: one that an earlier process rented is still there, to be released. That goes as
    `scenario` says, whatever is played next.
    """

    def __init__(
        self,
        *,
        clock: Clock | None = None,
        scenario: Scenario | None = None,
        rented_before: bool = False,
    ) -> None:
        self._clock = clock or Clock()
        self._lock = Lock()  # held for a moment only, so that a release never waits
        self._session: _Session | None = None  # until its release is confirmed
        self._unconfirmed_releases = 0  # still to come
        self.play(scenario or Scenario())
        if rented_before:
            self._unconfirmed_releases = self.scenario.unconfirmed_releases
            earlier = Rental(NAME, PRICE, lasts=0, model="synthesised")
            self._session = _Session(earlier, self._clock.now(), self.scenario)
            self._session.released.set()

    def play(self, scenario: Scenario) -> None:
        """From the next rental on."""
        with self._lock:
            self.scenario = scenario
            self._tries_without_stock = scenario.tries_without_stock  # still to come

    def offers(self) -> list[Offer]:
        return [Offer(NAME, PRICE, in_stock=self._tries_without_stock <= 0)]

    def rent(
        self, highest_price: float, limit: float, report: Callable[[Step, Rental], None]
    ) -> Rental:
        with self._lock:
            if self._session:
                raise NotReleased("The GPU rented before is not confirmed as released.")
            if limit <= 0:
                raise CannotRent(f"A limit of ${limit:.2f} pays for no GPU.")
            if self._tries_without_stock > 0 or highest_price < PRICE:
                self._tries_without_stock -= 1
                raise NoStock(f"No GPU up to ${highest_price:.2f} an hour is free.")
            scenario = self.scenario
            self._tries_without_stock = scenario.tries_without_stock
            self._unconfirmed_releases += scenario.unconfirmed_releases
            rental = Rental(NAME, PRICE, lasts=limit / PRICE * 3600, model="synthesised")
            session = _Session(rental, self._clock.now() + rental.lasts, scenario)
            self._session = session
        for step, takes in (
            (Step.STARTING, scenario.takes.starting),
            (Step.LOADING, scenario.takes.loading),
        ):
            report(step, rental)
            self._pass(session, takes)
        return rental

    def make(self, order: Order) -> None:
        session = self._still(self._session)
        scenario = session.scenario
        session.ordered += 1
        if session.ordered == scenario.stalls_on:
            self._pass(session, session.ends - self._clock.now())
        began = self._clock.now()
        flac = _synthesised(order)
        done = began + order.length * scenario.takes.making
        self._pass(session, done - self._clock.now())
        if session.ordered == scenario.fails_on:
            raise GpuFailed("The model ran out of memory.")
        session.made[order.id] = flac

    def copy(self, id: str, to: Path) -> None:
        session = self._still(self._session)
        if id not in session.made:
            raise GpuFailed(f"The track {id} was not made on this GPU.")
        self._pass(session, session.scenario.takes.copying)
        try:
            with whole_file(to) as part:
                part.write_bytes(session.made[id])
        except OSError as wrong:
            raise NotWritten(
                f"The track {id} cannot be written to this computer's disk: {wrong.strerror}."
            ) from wrong

    def release(self, *, lost: bool = False) -> None:
        """This one loses nothing: what is rented it knows, `lost` or not."""
        with self._lock:
            if not (session := self._session):
                self._tries_without_stock = self.scenario.tries_without_stock
                return
            session.released.set()
        self._clock.wait(session.scenario.takes.releasing, until=Event())
        with self._lock:
            if self._session is not session:  # another call has released it meanwhile
                return
            if self._unconfirmed_releases:
                self._unconfirmed_releases -= 1
                raise NotReleased("The release of the GPU was not confirmed.")
            self._session = None

    def _pass(self, session: _Session, seconds: float) -> None:
        """Let the time of an action pass. The GPU has to be there still at its end."""
        if seconds > 0:
            self._clock.wait(seconds, until=session.released)
        self._still(session)

    def _still(self, session: _Session | None) -> _Session:
        """The session, when its GPU is there to be used."""
        if not session or session.released.is_set():
            raise NotRented("No GPU is rented.")
        if self._clock.now() >= session.ends:
            raise NotRented("The GPU has stopped itself: the limit is spent.")
        return session


def _synthesised(order: Order) -> bytes:
    # The audio packages take time to load.
    import numpy as np

    from syntone.synth import SAMPLE_RATE, synthesise, write_flac

    # A long track is one stretch of whole beats again and again: that is made in a moment.
    beat = 60 / order.tempo
    count = int(min(order.length, STRETCH) / beat)
    whole = order.length if order.length <= STRETCH else count * beat
    stretch = synthesise([number * beat for number in range(count)], whole, loudness=-16)
    flac = BytesIO()
    write_flac(flac, np.resize(stretch, (round(order.length * SAMPLE_RATE), stretch.shape[1])))
    return flac.getvalue()
