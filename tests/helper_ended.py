"""The helper, which somebody ends at the moment when it sets what a signal does, for the
`<count>`-th time: `helper_ended.py <count>`."""

import signal
import sys
from typing import Any

from syntone.gpu.runpod import __main__ as helper

set_signal, left = signal.signal, [int(sys.argv[1])]


def set_and_end(number: int, does: Any) -> Any:
    before = set_signal(number, does)
    left[0] -= 1
    if left[0] == 0:
        signal.raise_signal(signal.SIGTERM)
    return before


vars(signal)["signal"] = set_and_end
helper.main()
