"""No rental costs more than its limit, however slowly all of it goes and whoever is gone.

The cost is calculated here from what happens after another, not with the code's own formula. How
long gpunit waits is measured on gpunit itself, on a clock that only counts.
"""

import json
import math
import re
import time
import urllib.request
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import datetime
from io import BytesIO
from pathlib import Path
from urllib.parse import urlsplit
from urllib.response import addinfourl

import pytest
from gpunit import lifecycle, log, runpod
from gpunit.spec import Spec
from gpunit.state import State

from copies import PROJECT
from fake_runpod import FakeRunPod
from gpu_contract import rent
from syntone.gpu import CannotRent
from syntone.gpu.runpod import RunPodGpu, money
from syntone.runner import RELEASE_TAKES

# boot.py asks RunPod for the stop, gets no answer for 30 s, waits for 30 s and asks again.
STOPPING = 30 + 30 + 30
# As the two rentals of 2026-12-31 went: 6 minutes until the GPU was ready for tracks, then 85
# seconds to make a track of 5 minutes and 10 to copy it.
ONE_TRACK = 6 * 60 + 85 + 10


def cost(price: float, disk: int, seconds: float) -> float:
    """In dollars. The disk is paid for by the month, and February is the dearest."""
    return seconds / 3600 * price + seconds / (28 * 24 * 3600) * disk * 0.10


@dataclass
class SlowRunPod(urllib.request.OpenerDirector):
    """Every answer takes as long as `share` of the time that gpunit waits for one. The GPU can be
    reached from the `reached`th look at it on, or never."""

    share: float
    reached: int | None = None
    now: float = 0  # on the clock
    rented: float = 0  # when a GPU was asked for
    looks: int = 0
    read: float = 0  # when the log was read last
    given_back: float = 0

    def open(self, fullurl, data=None, timeout=0.0):
        started, self.now = self.now, self.now + self.share * timeout
        path = urlsplit(fullurl.full_url).path.removeprefix("/v2")
        status, body = 200, {}
        match fullurl.get_method(), path:
            case "GET", "/pods":
                body = {"pods": [], "pagination": {"hasNextPage": False}}
            case "GET", "/catalog/gpus/A":
                body = {"memory": 20, "price": {"secure": 0.25}}
            case "POST", "/pods":
                self.rented = started
                status, body = 201, {"id": "pod"}
            case "GET", "/pods/pod":
                self.looks += 1
                if self.looks != self.reached:
                    raise TimeoutError
                body = {"status": "RUNNING", "ssh": {"direct": {"host": "h", "port": 22}}}
            case "DELETE", "/pods/pod":
                self.given_back, status = self.now, 204
            case unknown:
                raise AssertionError(unknown)
        return addinfourl(BytesIO(json.dumps(body).encode()), fullurl.headers, path, status)


class SlowLogs(runpod.RunPod):
    """It never finds boot.py's line in the log, so gpunit looks for as long as it ever does."""

    def __init__(self, slow: SlowRunPod) -> None:
        super().__init__({"RUNPOD_API_KEY": "key"}, slow)
        self._slow = slow

    def log(self, pod_id: str, *, tail: int, since: str | None = None) -> list[str]:
        self._slow.now += self._slow.share * (runpod.LOG_READ_S + runpod.LOG_IDLE_S)
        self._slow.read = self._slow.now
        return []


@dataclass(frozen=True)
class Slowest:
    """The longest that it takes, in seconds from the moment when a GPU is asked for."""

    counting: float  # the GPU counts its own stop time by then, or gpunit does not take it
    given_back: float  # by then gpunit has given back one that it did not take


@pytest.fixture
def slowest(runpod: FakeRunPod, monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Slowest:
    monkeypatch.setattr(State, "keygen", lambda *_: "a public key")
    spec = Spec("syntone", "image", ("A",), 20, 3600, 30, timeout_s=money.WAITING)

    def refused(slow: SlowRunPod) -> SlowRunPod:
        clock = lifecycle.Clock(lambda: slow.now, lambda s: setattr(slow, "now", slow.now + s))
        monkeypatch.setattr(lifecycle, "CLOCK", clock)
        with log.redirect(lambda _: None), pytest.raises(log.Refusal):
            lifecycle.up(spec, SlowLogs(slow), State(tmp_path))
        return slow

    counting = given_back = 0.0
    for share in (step / 30 for step in range(1, 31)):
        never = refused(SlowRunPod(share))
        late = refused(SlowRunPod(share, reached=never.looks))
        counting = max(counting, late.read - late.rented)
        given_back = max(given_back, *(each.given_back - each.rented for each in (never, late)))
    assert counting > money.WAITING
    return Slowest(counting, given_back)


def every_limit_and_price() -> Iterator[tuple[float, float]]:
    for limit in range(5, 305, 5):
        for price in range(1, 101):
            yield limit / 100, price / 100


def test_the_worst_case_costs_no_more_than_the_limit_for_every_limit_and_price(
    slowest: Slowest,
) -> None:
    kept = 0
    for limit, price in every_limit_and_price():
        try:
            stop_time = money.stop_time(limit, price)
        except CannotRent:
            continue
        kept += 1
        worst = max(slowest.given_back, slowest.counting + stop_time + STOPPING)
        assert cost(price, money.DISK, worst) <= limit, (limit, price)
    assert kept > 5000


def test_a_limit_that_is_too_low_says_which_is_the_lowest_that_works() -> None:
    for limit, price in every_limit_and_price():
        try:
            money.stop_time(limit, price)
        except CannotRent as refused:
            found = re.search(rf"at \${price:.2f} an hour .* \$(\d+\.\d\d)\.$", str(refused))
            assert found, refused
            lowest = float(found[1])
            assert lowest > limit
            money.stop_time(lowest, price)
            with pytest.raises(CannotRent):
                money.stop_time(round(lowest - 0.05, 2), price)


def test_a_limit_that_works_gives_the_time_for_a_track_of_5_minutes() -> None:
    """The session is ended before the stop time, by what the release takes. A limit that leaves
    less than a track takes is money for nothing."""
    for limit, price in every_limit_and_price():
        try:
            stop_time = money.stop_time(limit, price)
        except CannotRent:
            continue
        assert stop_time - RELEASE_TAKES >= ONE_TRACK, (limit, price)


@pytest.mark.parametrize("length", [1, 60, 100, 150, 299, 300, 600])
def test_the_limit_that_the_page_wants_for_a_batch_is_taken_at_every_price(length: int) -> None:
    """The page lets nobody rent with less: `needed` in web/src/make/estimate.ts counts it so, to
    the cent above. What it lets through, or proposes, is not to be refused here. The numbers are
    those that the page has."""
    page = (PROJECT / "web/src/make/estimate.ts").read_text()

    def number(name: str) -> float:
        (found,) = re.findall(rf"^(?:export )?const {name} = ([\d /]+);", page, re.M)
        over, _, under = found.partition(" / ")
        return float(over) / float(under or 1)

    counted = max(length, number("LEAST_LENGTH"))
    minutes = (
        number("SETUP_MINUTES")
        + counted / number("LENGTH_MADE_IN_A_MINUTE")
        + counted / number("COPIED_IN_A_MINUTE")
        + number("RELEASE_MINUTES")
    )
    paid_for = money.STARTING + money.STOPPING + minutes * 60
    for cents in range(1, 101):
        price = cents / 100
        needed = math.ceil(paid_for / 3600 * (price + money.DISK_PRICE) * 100 - 1e-6) / 100
        money.stop_time(needed, price)


def test_the_spec_counts_the_minutes_of_a_limit_as_the_code_does() -> None:
    """`docs/design/spec.md`, 6.4. The page counts as the spec: `limitMinutes` in
    web/src/make/estimate.ts, whose test has the same example."""
    spec = " ".join((PROJECT / "docs/design/spec.md").read_text().split())
    ((beside, kept),) = re.findall(r"\$(\S+) and (\d+) s on a real one", spec)
    ((price, limit, real, pretend),) = re.findall(
        r"tracks at \$(\S+)/h: .*? A \$(\S+) limit is reached after (\d+) min on a real GPU "
        r"and after (\d+) min on the pretend one",
        spec,
    )

    assert float(beside) == round(money.DISK_PRICE, 4)
    assert int(kept) == money.STARTING + money.STOPPING
    assert int(real) == round(money.stop_time(float(limit), float(price)) / 60)
    assert int(pretend) == round(float(limit) / float(price) * 60)


@pytest.mark.parametrize(
    ("price", "lowest"), [(0.25, 0.10), (0.28, 0.15), (0.30, 0.15), (0.69, 0.30), (0.89, 0.35)]
)
def test_the_lowest_limits_at_the_prices_of_today(price: float, lowest: float) -> None:
    assert money.stop_time(lowest, price) - RELEASE_TAKES >= ONE_TRACK
    with pytest.raises(CannotRent, match=rf"\${lowest:.2f}\.$"):
        money.stop_time(round(lowest - 0.05, 2), price)


@pytest.mark.parametrize(("limit", "price"), [(0.15, 0.30), (0.25, 0.28), (1.00, 0.25)])
def test_what_runpod_is_asked_for_keeps_the_limit(
    runpod: FakeRunPod, gpu: RunPodGpu, slowest: Slowest, limit: float, price: float
) -> None:
    *others, dearest = (card for card in runpod.cards.values() if card.price < 0.5)
    for card in others:
        card.price = price - 0.02  # the limit has to hold for the dearest that may be taken
    dearest.price = price
    asked_at: list[float] = []  # before the helper starts, which can take seconds, and after that
    runpod.at_a_create = lambda: asked_at.append(time.time())
    asked_at.append(time.time())
    rental = rent(gpu, price, limit)

    asked = runpod.created[0].asked
    stop_time = int(asked["env"]["GPUNIT_CEILING"])
    assert rental.lasts == stop_time
    assert cost(price, asked["disk"], slowest.counting + stop_time + STOPPING) <= limit

    # Nobody watches, and the image never comes: then RunPod itself ends it.
    ends = datetime.fromisoformat(asked["stopAt"]).timestamp()
    first, last = asked_at
    assert ends - first >= slowest.counting + stop_time - 1  # never before the GPU's own stop
    assert cost(price, asked["disk"], ends - last + STOPPING) <= limit


@pytest.mark.parametrize(
    ("ahead", "says"),
    [(3600, "60 minutes ahead of RunPod's"), (-900, "15 minutes behind RunPod's")],
)
def test_with_a_clock_that_is_not_runpods_nothing_is_rented_and_it_says_to_set_it_right(
    runpod: FakeRunPod, gpu: RunPodGpu, ahead: float, says: str
) -> None:
    """The time of day at which RunPod is to stop the GPU goes by the clock of this computer."""
    runpod.faults.clock_behind = ahead

    with pytest.raises(CannotRent, match=says):
        gpu.offers()
    with pytest.raises(CannotRent, match=says):
        gpu.rent(0.30, 0.25, lambda *_: None)

    assert not runpod.created
    assert not any(call.startswith("POST") for call in runpod.heard)
    runpod.faults.clock_behind = 0
    gpu.rent(0.30, 0.25, lambda *_: None)


@pytest.mark.parametrize("ahead", [-60, 60])
def test_a_clock_that_is_a_minute_off_runpods_is_good_enough(
    runpod: FakeRunPod, gpu: RunPodGpu, ahead: float
) -> None:
    runpod.faults.clock_behind = ahead
    assert gpu.offers()
    gpu.rent(0.30, 0.25, lambda *_: None)
    assert len(runpod.created) == 1


def test_a_limit_that_is_too_low_rents_nothing(runpod: FakeRunPod, gpu: RunPodGpu) -> None:
    with pytest.raises(CannotRent, match=r"the lowest limit that works is \$0\.15"):
        gpu.rent(0.30, 0.10, lambda *_: None)
    assert not runpod.created
