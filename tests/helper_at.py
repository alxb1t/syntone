"""The helper, to which the server says something at a moment of its work: `helper_at.py <words>`.

Once it has written these words into its log it waits there until it is told something. So a signal
comes just then, which a test could not time from outside.
"""

import signal
import sys
import time

from syntone.gpu.runpod import __main__ as helper

log = helper._log


def wait_there(line: str) -> None:
    if sys.argv[1] not in line:
        log(line)
        return
    signal.pthread_sigmask(signal.SIG_BLOCK, [signal.SIGTERM])
    log(line)
    while signal.SIGTERM not in signal.sigpending():
        time.sleep(0.01)
    signal.pthread_sigmask(signal.SIG_UNBLOCK, [signal.SIGTERM])


vars(helper)["_log"] = wait_there
helper.main()
