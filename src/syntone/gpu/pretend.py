"""A GPU that is only pretended: it costs nothing, and its tracks are synthesised.

Practice mode and the tests run on it."""

from collections.abc import Callable
from dataclasses import dataclass, field
from io import BytesIO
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
# As the prototype's runs did: 5 minutes until it is ready, 1 for a track of 5 minutes.
PRACTICE = Takes(starting=120, loading=180, making=0.2, copying=5, releasing=5)


@dataclass(eq=False)
class _Session:
    rental: Rental
    ends: float  # when it stops itself, on the clock
    # It makes no more tracks: a release was called, confirmed or not.
    released: Event = field(default_factory=Event)
    made: dict[str, bytes] = field(default_factory=dict)


class PretendGpu:
    """Its actions take the time of `takes`, on the `clock` that its rental's time passes on.
    `rented_before`: one that an earlier process rented is still there, to be released."""

    def __init__(
        self,
        *,
        in_stock: bool = True,
        unconfirmed_releases: int = 0,
        rented_before: bool = False,
        takes: Takes = AT_ONCE,
        clock: Clock | None = None,
    ) -> None:
        self._in_stock = in_stock
        self._unconfirmed_releases = unconfirmed_releases
        self._takes = takes
        self._clock = clock or Clock()
        self._lock = Lock()  # held for a moment only, so that a release never waits
        self._session: _Session | None = None  # until its release is confirmed
        if rented_before:
            earlier = Rental(NAME, PRICE, lasts=0, model="synthesised")
            self._session = _Session(earlier, ends=self._clock.now())
            self._session.released.set()

    def offers(self) -> list[Offer]:
        return [Offer(NAME, PRICE, self._in_stock)]

    def rent(
        self, highest_price: float, limit: float, report: Callable[[Step, Rental], None]
    ) -> Rental:
        with self._lock:
            if self._session:
                raise NotReleased("The GPU rented before is not confirmed as released.")
            if limit <= 0:
                raise CannotRent(f"A limit of ${limit:.2f} pays for no GPU.")
            if not self._in_stock or highest_price < PRICE:
                raise NoStock(f"No GPU up to ${highest_price:.2f} an hour is free.")
            rental = Rental(NAME, PRICE, lasts=limit / PRICE * 3600, model="synthesised")
            session = self._session = _Session(rental, ends=self._clock.now() + rental.lasts)
        for step, takes in (
            (Step.STARTING, self._takes.starting),
            (Step.LOADING, self._takes.loading),
        ):
            report(step, rental)
            self._pass(session, takes)
        return rental

    def make(self, order: Order) -> None:
        session = self._still(self._session)
        began = self._clock.now()
        flac = _synthesised(order)
        done = began + order.length * self._takes.making
        self._pass(session, done - self._clock.now())
        session.made[order.id] = flac

    def copy(self, id: str, to: Path) -> None:
        session = self._still(self._session)
        if id not in session.made:
            raise GpuFailed(f"The track {id} was not made on this GPU.")
        self._pass(session, self._takes.copying)
        try:
            with whole_file(to) as part:
                part.write_bytes(session.made[id])
        except OSError as wrong:
            raise GpuFailed(f"The track {id} cannot be written: {wrong.strerror}.") from wrong

    def release(self) -> None:
        with self._lock:
            if not (session := self._session):
                return
            session.released.set()
        self._clock.wait(self._takes.releasing, until=Event())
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
