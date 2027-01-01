"""RunPod as gpunit asks it, in the helper: gpunit's own way there, and what Syntone adds to it."""

import os
import re
import signal
import threading
import time
from collections.abc import Callable, Collection
from contextlib import suppress
from dataclasses import dataclass, replace
from http.client import HTTPException
from types import FrameType
from typing import Any
from urllib.request import Request

from gpunit import log, runpod
from gpunit.library import SIGNALS
from gpunit.provider import Deleted, Lost, PodInfo, Unplaceable, pod_name
from gpunit.spec import Spec
from gpunit.state import State

from syntone.gpu.runpod import money
from syntone.gpu.runpod.turn import DAY, Turn

LOOKING = 1  # seconds from one look at the list of pods to the next
LONGEST = 2 * runpod.TIMEOUT_S  # that one call takes: until it is connected, then for its answer
SHOWN = 300  # characters that the page shows of what RunPod said, or of an error of the helper
# RunPod refuses every request that it does not take with the same status, 400, and only its words
# tell why. They were not collected, so no list of them is complete: what is in neither of these two
# is shown to who waits, and so is a lack of stock that comes again and again.
#
# A refusal with one of these words stays: waiting does not help.
TO_STAY = re.compile(
    r"\b(balance|fund|credit|payment|billing|spend|limits?\b|maximum|quota|image|invalid|permission)",
    re.IGNORECASE,
)
# One with these is for lack of stock. With words of both it can be either, and is shown, too.
ABOUT_STOCK = re.compile(
    r"\binstances?\b.*\bavailable|capacity|\bstock\b|\bresources\b.*\bdifferent machine",
    re.IGNORECASE | re.DOTALL,
)


@dataclass(frozen=True)
class Refusal:
    """What RunPod said when it refused to rent a GPU, to stand in a sentence."""

    why: str
    stays: bool  # asking again does not help
    about_stock: bool  # as far as its words tell


class RunPod(runpod.RunPod):
    """- It tells which GPU was rented, at the moment it is.
    - It asks for RunPod's own stop time, which gpunit does not know.
    - No signal ends the helper between the moment when a GPU is asked for and the one when gpunit
      has written down its name.
    - A GPU that was asked for without an answer can still appear for `settling` seconds.
    - An answer that is cut anywhere is none, and never an error that gpunit does not expect.
    - Every pod with our name is ours, whatever else is known of it: Syntone has one user.
    - As long as a release is not confirmed to its end, a file in the music folder says so. That
      a pod of ours was found is also known here, for a full disk may take no file; and so is when
      a GPU was asked for without an answer, for the folder may be gone by then.
    - Nothing that RunPod answers has the key in it or the secret of the rental, also when it says
      back what it was sent, or a program on the GPU prints it: gpunit and the helper write its
      words into the log, and the page shows them.
    - What RunPod answered last that was not good is kept, for who asks why a release failed.
    - The words with which it refused a GPU are kept, for a refusal is not always for lack of
      stock, as gpunit takes it."""

    def __init__(
        self, key: str, state: State, turn: Turn, tell: Callable[[str], None], settling: float
    ) -> None:
        super().__init__({"RUNPOD_API_KEY": key})
        self._hidden = {key}  # what no answer is to show
        self._state = state
        self._turn = turn
        self._tell = tell
        self._settling = settling
        self.creating = threading.Lock()  # held while it is decided whether a GPU is asked for
        self.created = False  # one was asked for, whatever came of it
        self.may_be_rented = False
        self.found_another = False  # there is a pod of ours, and none was asked for yet
        self.rented = ""  # the name of the one that was rented
        self.too_late = False  # to ask for another, or to say that there is none
        self.refused: int | None = None  # the status of the last answer that was not good; 0: none
        self.unplaced: dict[str, str] = {}  # what was said of each GPU that it refused to rent
        self._asked: float | None = None  # when a GPU was asked for that got no answer
        self._stop_at = ""
        self._came: list[int] = []  # the signals that wait
        self._handlers: dict[int, Any] = {}  # what they are for, while they wait

    def create(self, spec: Spec, gpu: str, pubkey: str, ceiling_s: int, *, nonce: str) -> str:
        with self.creating:
            if self.too_late:
                raise Unplaceable("the time for an answer is over")
            self.created = self.may_be_rented = True
        self._hidden.update(spec.env.values())
        self._hold_signals()
        try:
            # `settle` counts from it: the last moment at which this call can still be under way.
            self._mark(time.time() + LONGEST)
            self._stop_at = log.utc(money.STARTING + ceiling_s)
            self._turn.stops_in(money.STARTING + ceiling_s + money.STOPPING)
            self._asked = time.time() + LONGEST
            self.rented = super().create(spec, gpu, pubkey, ceiling_s, nonce=nonce)
            self._asked = None
        except Unplaceable as refusal:
            self._asked, self.may_be_rented = None, False
            self.unplaced[gpu] = self._words(str(refusal))
            self._let_signals()
            raise
        except Exception:
            now = time.time()  # however long it took
            if self._asked:
                self._asked = now
            with suppress(OSError):  # the folder is gone: then only this helper knows
                self._mark(now)
            self.settle(spec)
            self._let_signals()
            raise
        self._tell(gpu)
        return self.rented

    def refusal(self, free: Collection[str]) -> Refusal | None:
        """When no GPU was rented: the refusal that tells most of why. None when each was the usual
        answer, of a GPU that the prices did not call `free` a moment before."""
        refusals = []
        for gpu, said in self.unplaced.items():
            is_free = gpu in free
            to_stay, about_stock = bool(TO_STAY.search(said)), bool(ABOUT_STOCK.search(said))
            if is_free or to_stay:
                which = f"{gpu}, which its prices call free" if is_free else gpu
                why = f"RunPod refused the request for the {which}: {said}"
                stays, about_stock = to_stay and not about_stock, about_stock and not to_stay
                refusals.append(Refusal(why, stays, about_stock))
        return min(refusals, key=lambda one: (not one.stays, one.about_stock), default=None)

    def _words(self, refusal: str) -> str:
        """What RunPod said, of gpunit's line `create on '…' returned HTTP 400: …`."""
        said = refusal.partition(" returned HTTP 400: ")[2] or refusal
        return said[:SHOWN]

    def get(self, pod_id: str) -> PodInfo | None:
        """gpunit asks this first once it has written down the name of its pod."""
        self._let_signals()
        return super().get(pod_id)

    def settle(self, spec: Spec) -> None:
        """When a GPU was asked for and no answer came, wait until it is in the list, or until it is
        sure that none comes any more. Only then does the list say what is to be released."""
        if os.path.exists(self._state.pod):
            return
        asked = self._asked
        if asked is None:
            try:
                asked = self._state.pending.stat().st_mtime
            except OSError:  # there is none
                return
        left = min(asked + self._settling - time.time(), self._settling)  # a clock can be set back
        end = time.monotonic() + left
        while time.monotonic() < end:
            try:
                if self.list(spec.project, spec.image):
                    return
            except Lost as wrong:
                log.say(str(wrong))
            time.sleep(LOOKING)

    def delete(self, pod_id: str) -> Deleted:
        """gpunit forgets this pod once it is deleted, and only then asks which others there are.
        What is marked here it removes at the very end."""
        self.remember()
        return super().delete(pod_id)

    def remember(self) -> None:
        """Mark that something may be rented. Nothing was asked for that can still appear."""
        try:
            if not self._state.pending.exists():
                self._mark(0)
        except OSError as wrong:  # the disk is full, or gone: what is to be done now matters more
            log.say(f"the release is not marked as unconfirmed: {wrong}")

    def log(self, pod_id: str, *, tail: int, since: str | None = None) -> list[str]:
        """Comes past `_call`."""
        try:
            lines = super().log(pod_id, tail=tail, since=since)
        except HTTPException:
            return []
        return [self._without_hidden(line) for line in lines]

    def list(self, project: str, image: str) -> list[tuple[str, str]]:
        def ours(pod: dict[str, Any]) -> tuple[str, str] | None:
            if pod["name"] != pod_name(project) or pod["status"] == "TERMINATED":
                return None
            return str(pod["id"]), str(pod["status"])

        found = self._walk("/pods", "pods", "pod listing", ours)
        with self.creating:
            if found and not (self.created or self.found_another):
                self.found_another = True  # so this helper releases it; the rest is for a later one
                self.remember()
                # Nobody knows when it stops. A full disk ends the call here: it rents nothing now.
                self._turn.stops_in(DAY)
        return found

    def _call(self, method: str, path: str, body: object = None) -> runpod._Answer:
        try:
            answer = super()._call(method, path, body)
        except (OSError, ValueError, HTTPException):
            answer = runpod._Answer(status=0, body=b"")
        if not 200 <= answer.status < 300:
            self.refused = answer.status
        body = self._without_hidden(answer.body.decode(errors="surrogateescape"))
        return replace(answer, body=body.encode(errors="surrogateescape"))

    def _without_hidden(self, said: str) -> str:
        for hidden in self._hidden:
            said = said.replace(hidden, "…")
        return said

    def _mark(self, asked: float) -> None:
        self._state.pending.touch()
        os.utime(self._state.pending, (asked, asked))

    def _request(self, method: str, path: str, body: object = None) -> Request:
        if (method, path) == ("POST", "/pods") and isinstance(body, dict):
            body = body | {"stopAt": self._stop_at}
        return super()._request(method, path, body)

    def _hold_signals(self) -> None:
        def wait(number: int, frame: FrameType | None) -> None:
            self._came.append(number)

        self._handlers = {number: signal.signal(number, wait) for number in SIGNALS}

    def _let_signals(self) -> None:
        handlers, self._handlers = self._handlers, {}
        for number, handler in handlers.items():
            signal.signal(number, handler)
        if self._came:
            signal.raise_signal(self._came.pop())
