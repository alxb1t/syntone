"""The helper on a computer whose time of day is wrong: `helper_set.py <seconds>`, by which it was
set forward."""

import sys
import time

from syntone.gpu.runpod import __main__ as helper

right, forward = time.time, float(sys.argv[1])
vars(time)["time"] = lambda: right() + forward
helper.main()
