"""RunPod as gpunit asks it, in the helper: gpunit's own way there, and what Syntone adds to it."""

import signal
import threading
import time
from collections.abc import Callable
from types import FrameType
from typing import Any
from urllib.request import Request

from gpunit import log, runpod
from gpunit.library import SIGNALS
from gpunit.provider import Lost, NoImage, PodInfo, Unplaceable
from gpunit.spec import Spec
from gpunit.state import State

from syntone.gpu.runpod import money
from syntone.gpu.runpod.turn import Turn

LOOKING = 1  # seconds from one look at the list of pods to the next


class RunPod(runpod.RunPod):
    """- It tells which GPU was rented, at the moment it is.
    - It asks for RunPod's own stop time, which gpunit does not know.
    - No signal ends the helper between the moment when a GPU is asked for and the one when gpunit
      has written down its name.
    - A GPU that was asked for without an answer can still appear for `settling` seconds."""

    def __init__(
        self, key: str, state: State, turn: Turn, tell: Callable[[str], None], settling: float
    ) -> None:
        super().__init__({"RUNPOD_API_KEY": key})
        self._state = state
        self._turn = turn
        self._tell = tell
        self._settling = settling
        self.creating = threading.Lock()  # held while it is decided whether a GPU is asked for
        self.created = False  # one was asked for, whatever came of it
        self.may_be_rented = False
        self.rented = ""  # the name of the one that was rented
        self.too_late = False  # to ask for another, or to say that there is none
        self._stop_at = ""
        self._came: list[int] = []  # the signals that wait
        self._handlers: dict[int, Any] = {}  # what they are for, while they wait

    def create(self, spec: Spec, gpu: str, pubkey: str, ceiling_s: int, *, nonce: str) -> str:
        with self.creating:
            if self.too_late:
                raise Unplaceable("the time for an answer is over")
            self.created = self.may_be_rented = True
        self._hold_signals()
        try:
            self._state.pending.touch()  # `settle` counts from it
            self._stop_at = log.utc(money.STARTING + ceiling_s)
            self._turn.stops = time.time() + money.STARTING + ceiling_s + money.STOPPING
            self.rented = super().create(spec, gpu, pubkey, ceiling_s, nonce=nonce)
        except Unplaceable:
            self.may_be_rented = False
            self._let_signals()
            raise
        except Exception:
            self.settle(spec)
            self._let_signals()
            raise
        self._tell(gpu)
        return self.rented

    def get(self, pod_id: str) -> PodInfo | None:
        """gpunit asks this first once it has written down the name of its pod."""
        self._let_signals()
        return super().get(pod_id)

    def settle(self, spec: Spec) -> None:
        """When a GPU was asked for and no answer came, wait until it is in the list, or until it is
        sure that none comes any more. Only then does the list say what is to be released."""
        if self._state.pod.exists() or not self._state.pending.exists():
            return
        asked = self._state.pending.stat().st_mtime
        left = min(asked + self._settling - time.time(), self._settling)  # a clock can be set back
        end = time.monotonic() + left
        while time.monotonic() < end:
            try:
                if self.list(spec.project, spec.image):
                    return
            except (Lost, NoImage) as wrong:
                log.say(str(wrong))
            time.sleep(LOOKING)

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
