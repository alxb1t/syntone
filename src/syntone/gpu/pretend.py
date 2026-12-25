"""A GPU that is only pretended: it costs nothing, and its tracks are synthesised."""

import os
from collections.abc import Callable
from io import BytesIO
from pathlib import Path

from syntone.gpu import Offer, Order, Rental, Step

NAME = "Pretend GPU"
PRICE = 0.25  # dollars an hour


class PretendGpu:
    def __init__(self, *, in_stock: bool = True, unconfirmed_releases: int = 0) -> None:
        self._made: dict[str, bytes] = {}

    def offers(self) -> list[Offer]:
        return [Offer(NAME, PRICE, True)]

    def rent(
        self, highest_price: float, limit: float, report: Callable[[Step, Rental], None]
    ) -> Rental:
        rental = Rental(NAME, PRICE, lasts=limit / PRICE * 3600, model="synthesised")
        for step in Step:
            report(step, rental)
        return rental

    def make(self, order: Order) -> None:
        self._made[order.id] = _synthesised(order)

    def copy(self, id: str, to: Path) -> None:
        part = to.with_name(f".{to.name}.part")
        try:
            part.write_bytes(self._made[id])
            os.replace(part, to)
        finally:
            part.unlink(missing_ok=True)

    def release(self) -> None:
        pass


def _synthesised(order: Order) -> bytes:
    from syntone.synth import synthesise, write_flac  # its audio packages take time to load

    beat = 60 / order.tempo
    beats = [number * beat for number in range(int(order.length / beat))]
    flac = BytesIO()
    write_flac(flac, synthesise(beats, order.length, loudness=-16))
    return flac.getvalue()
