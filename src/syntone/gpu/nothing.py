"""The GPU of an app that can rent none. It says why."""

from collections.abc import Callable
from pathlib import Path

from syntone.gpu import CannotRent, NotRented, Offer, Order, Rental, Step


class NoGpu:
    def __init__(self, why: str) -> None:
        self._why = why

    def offers(self) -> list[Offer]:
        raise CannotRent(self._why)

    def rent(
        self, highest_price: float, limit: float, report: Callable[[Step, Rental], None]
    ) -> Rental:
        raise CannotRent(self._why)

    def make(self, order: Order) -> None:
        raise NotRented(self._why)

    def copy(self, id: str, to: Path) -> None:
        raise NotRented(self._why)

    def release(self) -> None:
        pass
