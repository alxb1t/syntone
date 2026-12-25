"""A GPU that is only pretended: it costs nothing, and its tracks are synthesised."""

import time
from collections.abc import Callable
from dataclasses import dataclass, field
from io import BytesIO
from pathlib import Path
from threading import Lock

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


@dataclass(eq=False)
class _Session:
    rental: Rental
    ends: float  # when it stops itself, on the clock
    released: bool = False  # it makes no more tracks: a release was called, confirmed or not
    made: dict[str, bytes] = field(default_factory=dict)


class PretendGpu:
    """It is ready at once. `clock` counts the seconds in which a rental's time passes.
    `rented_before`: one that an earlier process rented is still there, to be released."""

    def __init__(
        self,
        *,
        in_stock: bool = True,
        unconfirmed_releases: int = 0,
        rented_before: bool = False,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._in_stock = in_stock
        self._unconfirmed_releases = unconfirmed_releases
        self._clock = clock
        self._lock = Lock()  # held for a moment only, so that a release never waits
        self._session: _Session | None = None  # until its release is confirmed
        if rented_before:
            earlier = Rental(NAME, PRICE, lasts=0, model="synthesised")
            self._session = _Session(earlier, ends=clock(), released=True)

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
            session = self._session = _Session(rental, ends=self._clock() + rental.lasts)
        for step in Step:
            self._still(session)
            report(step, rental)
        self._still(session)
        return rental

    def make(self, order: Order) -> None:
        session = self._still(self._session)
        flac = _synthesised(order)
        self._still(session).made[order.id] = flac

    def copy(self, id: str, to: Path) -> None:
        session = self._still(self._session)
        if id not in session.made:
            raise GpuFailed(f"The track {id} was not made on this GPU.")
        try:
            with whole_file(to) as part:
                part.write_bytes(session.made[id])
        except OSError as wrong:
            raise GpuFailed(f"The track {id} cannot be written: {wrong.strerror}.") from wrong

    def release(self) -> None:
        with self._lock:
            if not self._session:
                return
            self._session.released = True
            if self._unconfirmed_releases:
                self._unconfirmed_releases -= 1
                raise NotReleased("The release of the GPU was not confirmed.")
            self._session = None

    def _still(self, session: _Session | None) -> _Session:
        """The session, when its GPU is there to be used."""
        if not session or session.released:
            raise NotRented("No GPU is rented.")
        if self._clock() >= session.ends:
            raise NotRented("The GPU has stopped itself: the limit is spent.")
        return session


def _synthesised(order: Order) -> bytes:
    from syntone.synth import synthesise, write_flac  # its audio packages take time to load

    beat = 60 / order.tempo
    beats = [number * beat for number in range(int(order.length / beat))]
    flac = BytesIO()
    write_flac(flac, synthesise(beats, order.length, loudness=-16))
    return flac.getvalue()
