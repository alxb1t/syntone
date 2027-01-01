"""The real GPU: rented at RunPod, through gpunit.

    this class ──▶ the helper, a process that rents and holds the GPU ──gpunit──▶ RunPod
        └────────── the tunnel that gpunit opened ──▶ the runner on the GPU, which makes the tracks

The helper releases the GPU when it is told to, and when this process is gone.
"""

import secrets
import sys
import time
from collections.abc import Callable
from contextlib import suppress
from dataclasses import dataclass, field
from pathlib import Path
from threading import Event, Lock
from typing import Any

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
from syntone.gpu.runpod import money, prices
from syntone.gpu.runpod.helper import Helper
from syntone.gpu.runpod.remote import PATIENCE, SECRET, Remote, Unreachable
from syntone.gpu.runpod.turn import at_work, may_be_rented

# What the GPU runs, by its digest, and the checksum of the files in `image/` it was built from.
# `make pin` writes both, once GitHub has built the image.
IMAGE, BUILT_FROM = Path(__file__).with_name("image.txt").read_text().split()

# The two lines in `.env`, and what is said when one is missing.
SWITCHED_OFF = (
    "Renting is switched off. To rent a real GPU, add the line SYNTONE_RENT=1 to .env in the "
    "project's folder and start Syntone again; `make practice` runs Make on a pretend one."
)
NO_KEY = (
    "There is no RunPod key. Add it as the line RUNPOD_API_KEY=… to .env in the project's folder "
    "and start Syntone again."
)

NOT_READY = "The GPU was not ready within 15 minutes."
NOT_CONFIRMED = "The GPU rented before is not confirmed as released."

API = "https://api.runpod.io/v2"
MODEL = "ACE-Step 1.5 acestep-v15-turbo + acestep-5Hz-lm-1.7B"

# In seconds. The first four are what the interface promises, less the wait for a last answer.
RENTING = 15 * 60 - PATIENCE
MAKING = 10 * 60 - PATIENCE
COPYING = 5 * 60 - PATIENCE
RELEASING = 55
ANSWERING = 28  # after which `rent` does not say any more that nothing was rented
ASKING = 0.2  # from one question to the next
SILENCE = 3 * PATIENCE  # after which a GPU that did answer is given up
LOOKING = 30  # from one look at the GPU's log to the next; it is gone a minute after its program
SETTLING = 30  # after which a GPU that was asked for without an answer does not appear any more
PAUSE = 5  # from one try to release to the next, when this process is gone; they get longer
IN_VAIN = 3  # tries in a row after which a refusal for stock of a GPU that is free is told
LOST = 24 * 3600  # for which a GPU is taken to run of which only the caller knows

KEEP_AWAKE = sys.platform == "darwin"  # a rental on a Mac: it does not fall asleep by itself


@dataclass(eq=False)
class _Session:
    """From the start of `rent` to `release`. `secret` is what the runner on its GPU asks of whoever
    asks it. It is here, with the helper and RunPod, and on the GPU, and nowhere else."""

    secret: str = field(default_factory=lambda: secrets.token_urlsafe(32), repr=False)
    released: Event = field(default_factory=Event)
    helper: Helper | None = None
    ends: float = 0  # when the GPU stops itself, on the clock
    remote: Remote | None = None  # once it is ready for tracks


class RunPodGpu:
    """`key` is the RunPod key. `folder` is the music folder, where the state of a rental is.
    Without `may_rent` it rents nothing, but releases what is rented still.
    `clock` counts the seconds in which a rental's time passes, also while this computer sleeps."""

    def __init__(
        self,
        key: str,
        folder: Path,
        *,
        may_rent: bool = False,
        api: str = API,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self._key = key
        self._may_rent = may_rent
        self._folder = folder
        self._half = folder / ".gpunit/copying"  # the track that is being copied
        self._api = api
        self._clock = clock
        self._kept = prices.KeptOffers()
        self._lock = Lock()  # held for a moment only, so that a release never waits for it
        self._session: _Session | None = None
        self._half_is_old = True  # an earlier process may have been killed while it copied
        self._in_vain = 0  # so many tries in a row a GPU that is free was refused for stock
        self._helper: Helper | None = None  # the one that was started last
        self._unconfirmed = False  # a release was needed, whatever the music folder says by now

    def offers(self) -> list[Offer]:
        self._check_that_it_may_rent()
        return self._kept.offers(self._key, self._api)

    def _check_that_it_may_rent(self) -> None:
        if not self._may_rent:
            raise CannotRent(SWITCHED_OFF)
        if not self._key:
            raise CannotRent(NO_KEY)

    def rent(
        self, highest_price: float, limit: float, report: Callable[[Step, Rental], None]
    ) -> Rental:
        started = time.monotonic()
        end = started + RENTING
        session = _Session()
        with self._lock:
            helping = self._helper and not self._helper.over
            if self._session or helping or self._in_use():
                raise NotReleased(NOT_CONFIRMED)
            self._session = session
            self._half_is_old = False
        try:
            rental = self._start(session, highest_price, limit, started + ANSWERING, end)
        except (NoStock, CannotRent, NotReleased):  # nothing was rented
            if session.helper and not session.helper.waits:  # so it ends
                session.helper.ended(RELEASING)
            with self._lock:
                if self._session is session:
                    self._session = None
            raise
        report(Step.STARTING, rental)
        remote = Remote(self._told(session, end)["port"], session.secret)
        report(Step.LOADING, rental)
        # Its program answers only once PyTorch is loaded, which can take minutes.
        self._wait(session, "ready", remote.model, end, NOT_READY, heard=end)
        session.remote = remote
        return rental

    def make(self, order: Order) -> None:
        session, remote = self._ready()
        end = time.monotonic() + MAKING
        late = "The track was not made within 10 minutes."
        self._wait(session, "made", lambda: remote.track(order), end, late)

    def copy(self, id: str, to: Path) -> None:
        session, remote = self._ready()
        end = time.monotonic() + COPYING
        try:
            with whole_file(to, self._half) as part, part.open("wb") as file:
                for data in remote.audio(id):
                    file.write(data)
                    if time.monotonic() > end:
                        raise GpuFailed(f"The track {id} was not copied within 5 minutes.")
        except Unreachable as wrong:
            self._still(session)
            raise GpuFailed(f"The connection broke while the track {id} was copied.") from wrong
        except OSError as wrong:
            raise NotWritten(
                f"The track {id} cannot be written to this computer's disk: {wrong.strerror}."
            ) from wrong

    def release(self, *, lost: bool = False) -> None:
        self._in_vain = 0
        with self._lock:
            if self._session:
                self._session.released.set()
                self._session = None
            helper = self._helper
            if not helper or helper.over:
                # One that ended without saying that nothing is rented may have known of a GPU
                # of which the music folder has nothing.
                lost = lost or self._unconfirmed or bool(helper and not helper.released)
                if not (lost or self._in_use()):
                    self._clear()
                    return
                self._unconfirmed = True
                if not self._key:
                    raise NotReleased(f"A GPU may still cost money, and is not released. {NO_KEY}")
                try:
                    # One that may be lost is in no file here: only RunPod's list has it.
                    known = may_be_rented(self._folder)
                    task = {"known": known, "lost": LOST if lost else 0}
                    helper = self._helper = self._new_helper(task)
                except OSError as wrong:
                    raise NotReleased(f"The GPU cannot be released: {wrong.strerror}.") from wrong
        if not helper.release(RELEASING):
            if why := helper.why_not:
                raise NotReleased(_sentence(f"The GPU is not released: {why}"))
            if not helper.released and helper.ended(1):
                how = helper.last_words().replace(self._key, "…")
                raise NotReleased(
                    _sentence(f"The GPU is not released: the program that releases it {how}")
                )
            raise NotReleased("RunPod has not confirmed the release: the GPU may still cost money.")
        self._unconfirmed = False
        self._clear()

    def _clear(self) -> None:
        """Nothing is rented, so no other process copies either."""
        if self._half_is_old:
            with suppress(OSError):
                self._half.unlink()

    def _start(
        self, session: _Session, highest_price: float, limit: float, answer_by: float, end: float
    ) -> Rental:
        """Rent a GPU. Ends with NoStock, CannotRent or NotReleased only when it has rented none."""
        self._check_that_it_may_rent()
        now = prices.offers(self._key, self._api)
        offers = [offer for offer in now if offer.price <= highest_price]
        cards = {offer.gpu: offer.price for offer in offers}
        no_stock = f"No GPU up to ${highest_price:.2f} an hour is free."
        if not cards:
            raise NoStock(no_stock)
        dearest = max(cards.values())
        lasts = money.stop_time(limit, dearest)
        rental = {
            "gpus": list(cards),
            "max_hourly": dearest,
            "ceiling_s": lasts,
            "timeout_s": money.WAITING,
            "env": {SECRET: session.secret},
        }
        free = [offer.gpu for offer in offers if offer.in_stock]
        task = {"rent": rental, "free": free, "answer_by": answer_by, "look_every": LOOKING}
        with self._lock:
            if session.released.is_set():
                raise NotRented("The GPU was released before it was rented.")
            try:
                session.helper = self._helper = self._new_helper(task)
            except OSError as wrong:
                raise CannotRent(f"The music folder cannot be used: {wrong.strerror}.") from wrong
        try:
            gpu = self._told(session, end)["gpu"]
        except NoStock as none:
            raise NoStock(no_stock, said=none.said) from none
        self._in_vain = 0
        session.ends = self._clock() + lasts
        return Rental(gpu, cards[gpu], lasts, MODEL)

    def _new_helper(self, task: dict[str, Any]) -> Helper:
        """Without a GPU to `rent` it only releases."""
        known = {"key": self._key, "api": self._api, "image": IMAGE, "keep_awake": KEEP_AWAKE}
        return Helper(self._folder, known | {"settling": SETTLING, "pause": PAUSE} | task)

    def _in_use(self) -> bool:
        """Whether something may be rented, or a helper is at work, by whatever process."""
        return may_be_rented(self._folder) or at_work(self._folder)

    def _told(self, session: _Session, end: float) -> dict[str, Any]:
        """The next that the helper of this session says, when it is not the end."""
        assert session.helper
        event = session.helper.event(end - time.monotonic())
        if session.released.is_set():
            raise NotRented("The GPU was released.")
        why = event.get("why", "the reason is in the log")
        match event.get("ended"):
            case "NoStock":
                raise NoStock(_sentence(why), said=self._to_tell(event))
            case "CannotRent":
                raise CannotRent(_sentence(f"No GPU can be rented: {why}"))
            case "NotReleased":
                raise NotReleased(_sentence(why) if "why" in event else NOT_CONFIRMED)
            case "GpuFailed":
                raise GpuFailed(_sentence(f"The GPU failed: {why}"))
        if not event:
            if session.helper.ended(1):
                raise GpuFailed("The GPU is lost: the program that holds it has ended.")
            raise GpuFailed(NOT_READY)
        return event

    def _to_tell(self, no_stock: dict[str, Any]) -> str | None:
        """What RunPod said of a GPU that its prices call free, if it is to be shown to who waits.
        A refusal for stock is, once it comes for the third time in a row: before, another one can
        have taken the GPU since the prices were read."""
        self._in_vain = self._in_vain + 1 if "said" in no_stock else 0
        if not self._in_vain or no_stock["about_stock"] and self._in_vain < IN_VAIN:
            return None
        return _sentence(no_stock["said"])

    def _ready(self) -> tuple[_Session, Remote]:
        session = self._session
        if not session or not session.remote:
            raise NotRented("No GPU is rented.")
        self._still(session)
        return session, session.remote

    def _still(self, session: _Session) -> None:
        """Ends with the reason when the GPU of this session is not there any more."""
        if session.released.is_set():
            raise NotRented("No GPU is rented.")
        if self._clock() >= session.ends:
            raise NotRented("The GPU has stopped itself: the limit is spent.")
        if session.helper and session.helper.finished:
            self._told(session, time.monotonic() + PATIENCE)

    def _wait(
        self,
        session: _Session,
        done: str,
        ask: Callable[[], dict[str, Any]],
        end: float,
        late: str,
        heard: float | None = None,
    ) -> None:
        """Ask the runner again and again, until something is `done`. `heard` is when it answered
        last: now, unless something else is given."""
        heard = heard or time.monotonic()
        while True:
            self._still(session)
            try:
                answer = ask()
                heard = time.monotonic()
            except Unreachable:  # a tunnel that broke is opened again
                answer = {}
            if answer.get("state") == done:
                return
            if "why" in answer:
                why = _sentence(f"The model failed: {answer['why']}")
            elif time.monotonic() > end:
                why = late
            elif time.monotonic() > heard + SILENCE:
                why = "The GPU does not answer any more."
            else:
                session.released.wait(ASKING)
                continue
            assert session.helper
            session.helper.keep_log()
            raise GpuFailed(why)


def _sentence(said: str) -> str:
    """What gpunit or the model has said, as the page shows it."""
    line = " ".join(said.split())
    return f"{line[0].upper()}{line[1:].rstrip('.')}."
