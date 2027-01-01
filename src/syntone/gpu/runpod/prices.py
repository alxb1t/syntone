"""What RunPod asks for each GPU that Syntone rents, and which of them are free, now.

Its answers also say what time it is at RunPod. RunPod is asked to stop a rented GPU at a time of
day that this computer counts, so nothing is offered while the two clocks are not the same.
"""

import json
import math
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as TooLate
from email.utils import parsedate_to_datetime
from http.client import HTTPException, HTTPMessage
from threading import Lock
from typing import Any
from urllib.parse import quote

from syntone.gpu import CannotRent, Offer
from syntone.gpu.runpod import money

# Their names at RunPod, in the order they are tried: the cheap ones first. Each has the 20 GB that
# the model needs. The last three cost about three times as much, and are only for when no other is
# free: the highest price of Make leaves them out until the operator raises it.
GPUS = (
    "NVIDIA RTX A4500",
    "NVIDIA RTX A5000",
    "NVIDIA RTX 4000 Ada Generation",
    "NVIDIA L4",
    "NVIDIA RTX PRO 4500 Blackwell",
    "NVIDIA GeForce RTX 4090",
)

LONGEST = 9.0  # seconds that all answers together may take
OFF = 2 * 60  # seconds that the clock of this computer may be ahead of RunPod's, or behind
KEPT = 4.0  # seconds for which a page gets what RunPod said last; it asks again after 5
SHOWN = 500  # characters of an answer that is not understood, for the log


def offers(key: str, api: str) -> list[Offer]:
    """Those, less the ones that RunPod has no more or names no price for: such a one could be
    rented without end for any limit. Ends with CannotRent, also when none is left, and when the
    clock of this computer is not RunPod's."""
    end = time.monotonic() + LONGEST
    threads = ThreadPoolExecutor(len(GPUS))
    try:
        asked = [threads.submit(_offer, gpu, key, api) for gpu in GPUS]
        found = [each.result(max(0, end - time.monotonic())) for each in asked]
    except (OSError, HTTPException, TooLate) as wrong:
        raise CannotRent("RunPod is not reached: try again later.") from wrong
    finally:
        threads.shutdown(wait=False, cancel_futures=True)
    _same_time([ahead for _, ahead in found if ahead is not None])
    if offers := [offer for offer, _ in found if offer]:
        return offers
    raise CannotRent("RunPod offers none of the GPUs that Syntone can use.")


class KeptOffers:
    """What a page reads, which can be often and from several tabs: RunPod is asked at most once in
    KEPT seconds. What rents asks `offers` itself, for money goes by that."""

    def __init__(self) -> None:
        self._lock = Lock()  # held while RunPod is asked: who comes meanwhile gets the same answer
        self._asked = -math.inf
        self._answer: list[Offer] | CannotRent = []

    def offers(self, key: str, api: str) -> list[Offer]:
        """As `offers` above, but for how old they can be."""
        with self._lock:
            if time.monotonic() >= self._asked + KEPT:
                try:
                    self._answer = offers(key, api)
                except CannotRent as none:
                    self._answer = none
                self._asked = time.monotonic()
            if isinstance(self._answer, CannotRent):
                raise CannotRent(str(self._answer)) from self._answer
            return self._answer


def _same_time(ahead: list[float]) -> None:
    """Ends with CannotRent when the clock of this computer is more than OFF from RunPod's.
    `ahead` is what each answer said of it; one that was long on its way says too much."""
    least = min(ahead, key=abs, default=0)
    if abs(least) > OFF:
        where = "ahead of" if least > 0 else "behind"
        raise CannotRent(
            f"The clock of this computer is {abs(least) / 60:.0f} minutes {where} RunPod's. "
            "Set it right, then try again: the time at which a rented GPU is stopped goes by it."
        )


def _offer(gpu: str, key: str, api: str) -> tuple[Offer | None, float | None]:
    """The offer, when there is one, and the seconds that the clock of this computer is ahead of
    RunPod's, when the answer says what time it is there."""
    request = urllib.request.Request(
        f"{api}/catalog/gpus/{quote(gpu)}?include=AVAILABILITY&product=POD&cloud=SECURE",
        # RunPod refuses Python's own name.
        headers={"Authorization": f"Bearer {key}", "User-Agent": "syntone"},
    )
    try:
        # Made anew each time: it takes the proxy that the environment names now.
        with urllib.request.build_opener(_NoRedirect).open(request, timeout=LONGEST) as answer:
            said = answer.read()
            ahead = _ahead(answer.headers)
    except urllib.error.HTTPError as refused:
        if refused.code == 404:
            return None, None
        if refused.code in (401, 403):
            raise CannotRent("RunPod does not accept the key.") from refused
        raise CannotRent(f"RunPod gives no prices now: it answered {refused.code}.") from refused
    try:
        card = json.loads(said)
        price = float((card["price"] or {}).get("secure") or 0)
        if price <= 0:
            return None, ahead
        kept = money.STARTING + money.STOPPING
        return Offer(gpu, price, _in_stock(card), beside=money.DISK_PRICE, kept=kept), ahead
    except (AttributeError, KeyError, TypeError, ValueError) as wrong:
        came = said.decode(errors="replace").replace(key, "…")[:SHOWN]
        wrong.add_note(f"RunPod said of the {gpu}: {came}")
        raise CannotRent(
            "Syntone does not understand what RunPod says about its prices: it may have changed."
        ) from wrong


def _ahead(headers: HTTPMessage) -> float | None:
    try:
        return time.time() - parsedate_to_datetime(headers["Date"]).timestamp()
    except (TypeError, ValueError):  # it has none, or one that is no date
        return None


def _in_stock(card: dict[str, Any]) -> bool:
    centres = card.get("dataCenters") or []  # left out when there is none
    return any(centre["availability"] in ("HIGH", "MEDIUM", "LOW") for centre in centres)


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """A redirect would take the key to another host."""

    def redirect_request(self, *_: Any, **__: Any) -> None:
        return None
