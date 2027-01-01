"""The spend limit, turned into the time after which a rented GPU stops itself.

    asked for a GPU ──▶ STARTING ──▶ the GPU's own stop time ──▶ STOPPING
    └──────────────── all of it is paid for, and fits in the limit ─────┘

RunPod is taken to bill from the moment it is asked, the pull of the image included. The GPU counts
its stop time only once the image runs, in gpunit's `boot.py`.

- While this computer is there, gpunit gives back a GPU that is not up within STARTING. So the limit
  holds, whatever happens later: the GPU stops itself.
- When this computer is gone or asleep during the pull, nobody gives the GPU back, and a pull may
  take longer than STARTING. For that, RunPod itself is asked to stop the GPU by the end of the stop
  time (`stopAt`), by its own clock and the time of this computer. Nothing is rented while the two
  clocks are more than two minutes apart: `prices.py` compares them.
- Not covered: a RunPod that does not carry out the stops it is asked for, and a machine at RunPod
  that starts anew, where the stop time counts from the start again; `stopAt` still ends that one.
"""

import math

from gpunit import hostkey, lifecycle, runpod

from syntone.gpu import CannotRent

# Seconds that a new GPU has to be reached, or gpunit gives it back. The first one took 308: RunPod
# loads the image, 5 GB, anew on each machine.
WAITING = 600

# In seconds: the longest from asking for a GPU to the start of its stop time. gpunit's waits end
# only after a last pause and a last question, and a question has a time of its own.
STARTING = (
    runpod.TIMEOUT_S  # asking for the GPU
    + (WAITING + lifecycle.POLL_S + runpod.TIMEOUT_S)  # until it is reached
    # until its log is read. It says that the stop time counts, or the GPU is given back
    + (hostkey.LOG_WAIT_S + lifecycle.POLL_S + runpod.LOG_READ_S + runpod.LOG_IDLE_S)
)
STOPPING = 30 + 30 + 30  # boot.py asks for the stop without an answer, waits and asks again

# A stop time below it is money for nothing: it does not leave the time for one track of 5 minutes.
# As the two rentals of 2026-12-31 went: 6 minutes until the GPU was ready for tracks, 85 seconds to
# make the track and 10 to copy it. And the session is ended 70 seconds before the stop time, for
# the release: RELEASE_TAKES in `syntone/runner.py`.
SHORTEST = 6 * 60 + 85 + 10 + 70

# A running GPU's disk is billed beside its hourly price: $0.10 a GB and month, by the second.
# Traffic is free. From docs.runpod.io/pods/pricing, read on 2026-12-25. Whether the disk of a GPU
# that has stopped itself is billed until it is deleted is not known: the plan of iteration 9, in
# `.factory/iterations/`, says how to see.
DISK = 30  # GB beside the image: the models are 10
DISK_PRICE = DISK * 0.10 / (28 * 24)  # dollars an hour, in the shortest month

STEP = 0.05  # dollars, from one limit that can be set to the next


def stop_time(limit: float, price: float) -> int:
    """The seconds after which a GPU of `price` dollars an hour has to stop itself, so that it never
    costs more than `limit` dollars. Ends with CannotRent when they are fewer than SHORTEST."""
    left = math.floor(limit / _a_second(price)) - STARTING - STOPPING
    if left < SHORTEST:
        lowest = math.ceil((STARTING + SHORTEST + STOPPING) * _a_second(price) / STEP) * STEP
        raise CannotRent(
            f"A limit of ${limit:.2f} is too low: at ${price:.2f} an hour "
            f"the lowest limit that works is ${lowest:.2f}."
        )
    return left


def _a_second(price: float) -> float:
    return (price + DISK_PRICE) / 3600
