"""What RunPod asks for each GPU that Syntone rents, and which of them are free, now."""

import json
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as TooLate
from http.client import HTTPException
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
SHOWN = 500  # characters of an answer that is not understood, for the log


def offers(key: str, api: str) -> list[Offer]:
    """Those, less the ones that RunPod has no more or names no price for: such a one could be
    rented without end for any limit. Ends with CannotRent, also when none is left."""
    end = time.monotonic() + LONGEST
    threads = ThreadPoolExecutor(len(GPUS))
    try:
        asked = [threads.submit(_offer, gpu, key, api) for gpu in GPUS]
        found = [each.result(max(0, end - time.monotonic())) for each in asked]
    except (OSError, HTTPException, TooLate) as wrong:
        raise CannotRent("RunPod is not reached: try again later.") from wrong
    finally:
        threads.shutdown(wait=False, cancel_futures=True)
    if offers := [offer for offer in found if offer]:
        return offers
    raise CannotRent("RunPod offers none of the GPUs that Syntone can use.")


def _offer(gpu: str, key: str, api: str) -> Offer | None:
    request = urllib.request.Request(
        f"{api}/catalog/gpus/{quote(gpu)}?include=AVAILABILITY&product=POD&cloud=SECURE",
        # RunPod refuses Python's own name.
        headers={"Authorization": f"Bearer {key}", "User-Agent": "syntone"},
    )
    try:
        # Made anew each time: it takes the proxy that the environment names now.
        with urllib.request.build_opener(_NoRedirect).open(request, timeout=LONGEST) as answer:
            said = answer.read()
    except urllib.error.HTTPError as refused:
        if refused.code == 404:
            return None
        if refused.code in (401, 403):
            raise CannotRent("RunPod does not accept the key.") from refused
        raise CannotRent(f"RunPod gives no prices now: it answered {refused.code}.") from refused
    try:
        card = json.loads(said)
        price = float((card["price"] or {}).get("secure") or 0)
        if price <= 0:
            return None
        kept = money.STARTING + money.STOPPING
        return Offer(gpu, price, _in_stock(card), beside=money.DISK_PRICE, kept=kept)
    except (AttributeError, KeyError, TypeError, ValueError) as wrong:
        came = said.decode(errors="replace").replace(key, "…")[:SHOWN]
        wrong.add_note(f"RunPod said of the {gpu}: {came}")
        raise CannotRent(
            "Syntone does not understand what RunPod says about its prices: it may have changed."
        ) from wrong


def _in_stock(card: dict[str, Any]) -> bool:
    centres = card.get("dataCenters") or []  # left out when there is none
    return any(centre["availability"] in ("HIGH", "MEDIUM", "LOW") for centre in centres)


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """A redirect would take the key to another host."""

    def redirect_request(self, *_: Any, **__: Any) -> None:
        return None
