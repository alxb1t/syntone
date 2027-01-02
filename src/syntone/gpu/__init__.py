"""The one way to a rented GPU: the five actions of `Gpu`, and what each of them promises.

A session is `rent`, then `make` and `copy` for each track, then `release`. For all five:

- **Money.** Once `rent` was called, a GPU may cost money until `release` has returned, however
  `rent`, `make` or `copy` ended. Only `NoStock` and `CannotRent` say that nothing was rented.
- **Threads.** Each action blocks, so none belongs on an event loop. `rent`, `make` and `copy` come
  one after the other, from any thread. `offers` and `release` come from any thread at any time,
  also while another action runs.
- **Failures.** An action takes at most the time it names, then fails. Each failure is a `GpuError`,
  and its text is a sentence for the page, without a secret. What it leaves to do:
  - `GpuFailed` from `rent` or `make`: the rental makes no more tracks. One made before can perhaps
    still be copied. Then call `release`.
  - `GpuFailed` from `copy`: the rental goes on. Copy the track again, or leave it and make the next
    one. When the GPU itself is gone, `make` says so.
  - `NotWritten` from `copy`, which is a `GpuFailed`: this computer did not take the file, as when
    its disk is full. The rental goes on and the track is still on the GPU, but the next one would
    be lost in the same way: make no more until there is room.
  - `NotRented`: only `release` is left.
- **A crash.** When the process that rented is gone, its GPU is released without it, as soon as that
  is noticed. When the whole computer is gone, the GPU stops itself before the limit is passed. A
  copied track is whole. No rental is taken up again, and what was ordered and copied is known only
  if the caller wrote it down. The next process calls `release` before anything else, and says
  there whether it wrote down a rental that nobody has released: the GPU's own notes of it may be
  lost with the computer.
"""

from collections.abc import Callable
from dataclasses import dataclass
from enum import StrEnum
from pathlib import Path
from typing import Protocol


@dataclass(frozen=True)
class Offer:
    """A kind of GPU that can be rented, and what it costs now.

    A limit pays for more than the time that a rental lasts, and nobody is to find that out only
    after renting. So `Rental.lasts` is `limit / (price + beside) * 3600 - kept`, but for a second,
    with the figures of the dearest GPU up to the highest price, whichever is rented.
    """

    gpu: str  # its name at the provider
    price: float  # dollars an hour
    in_stock: bool
    beside: float = 0  # dollars an hour that are billed beside the price, as for its disk
    kept: float = 0  # seconds that the limit pays for in case the start and the stop are slow


@dataclass(frozen=True)
class Rental:
    """What was rented in the end."""

    gpu: str  # its name at the provider
    price: float  # dollars an hour
    lasts: float  # seconds from `Step.STARTING`: release it by then, for it may stop itself
    model: str  # what makes the tracks, as the library is to name it


@dataclass(frozen=True, kw_only=True)
class Order:
    """A track to make."""

    id: str  # the track's id in the library; no other order of the rental has it
    prompt: str
    tempo: float  # beats a minute
    length: float  # seconds
    seed: int  # from 0 to 2**31 - 1


class Step(StrEnum):
    """Where `rent` is, once there is a GPU."""

    STARTING = "starting"  # it is rented, and costs money from now on
    LOADING = "loading the models"


class GpuError(Exception):
    """What an action can end with. The text says why, to the operator."""


class CannotRent(GpuError):
    """Nothing was rented, and asking again helps only once the reason is gone: no key, the provider
    is not reached, a limit too low to be kept."""


class NoStock(GpuError):
    """Nothing was rented: no GPU up to the highest price is free. Ask again later.

    `said` is what the provider has said, as a sentence for the page, when that may be another
    reason than stock. It is to be shown to who waits, for it can be there to stay."""

    def __init__(self, text: str, *, said: str | None = None) -> None:
        super().__init__(text)
        self.said = said


class GpuFailed(GpuError):
    """Something broke: the GPU, the model, the connection, or the disk that is copied to."""


class NotWritten(GpuFailed):
    """A track could not be written to the disk of this computer. The GPU is not at fault."""


class NotRented(GpuError):
    """There is no GPU for this: none was rented, `release` was called, or its time was over."""


class NotReleased(GpuError):
    """The provider has not confirmed that nothing is rented: a GPU may still cost money."""


class Gpu(Protocol):
    def offers(self) -> list[Offer]:
        """Price and stock of every kind of GPU that `rent` takes, in the order it tries them.

        At most 10 seconds. Ends with CannotRent. Promises no GPU: another may take it first, and
        the answer can be some seconds old. `rent` goes by the prices of its own time.
        """
        ...

    def rent(
        self, highest_price: float, limit: float, report: Callable[[Step, Rental], None]
    ) -> None:
        """Rent one GPU of at most `highest_price` dollars an hour, and make it ready for tracks.

        The rental never costs more than `limit` dollars, start-up included. What was rented is told
        to `report`, and nowhere else: it is called once for each Step, in order, on the thread of
        `rent`; it is quick, raises nothing and calls no action.

        NoStock and CannotRent come within 30 seconds; it never waits for stock. Else at most 15
        minutes, 6 as a rule. Ends also with GpuFailed, with NotRented when `release` was called
        meanwhile, and with NotReleased, renting nothing, while an earlier rental, also of an
        earlier process, is not confirmed as released. After a release it can be called again.
        """
        ...

    def make(self, order: Order) -> None:
        """Make one track. It stays on the GPU until it is copied, and is lost with the rental.

        At most 10 minutes; about 85 seconds for a track of 5 minutes. Ends with GpuFailed or
        NotRented.
        """
        ...

    def copy(self, id: str, to: Path) -> None:
        """Copy a track that was made to the file `to`: FLAC, 48 kHz, 24 bit, stereo.

        The file appears, or replaces the one there, only when it is whole and the same as on the
        GPU. Can be called again for the same track, also after it failed.

        At most 5 minutes. Ends with GpuFailed, also when no such track was made; with NotWritten
        when `to` cannot be written; or with NotRented.
        """
        ...

    def release(self, *, lost: bool = False) -> None:
        """Give the GPU back. It returns only once the provider confirms that nothing is rented.

        The action that is running ends with NotRented soon after, and what was not copied is lost.
        It covers the rental of an earlier process, too. When nothing was rented since the last
        confirmed release it returns at once, without a key or a network.

        `lost`: the caller knows of a rental of an earlier process whose release was never
        confirmed, and this GPU may know nothing of it any more. Then the provider is asked in any
        case, and all that it has of ours is released.

        At most 1 minute. Ends with NotReleased: call it again, as often as it takes.
        """
        ...
