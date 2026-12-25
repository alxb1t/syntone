"""Stands in for a Mac's `caffeinate`: `fake_caffeinate.py <folder> <its arguments>`. As long as it
runs, the file `awake` in the folder has the arguments. It ends with the process after `-w`, which
is the one that started it."""

import os
import sys
import time
from pathlib import Path

awake, arguments = Path(sys.argv[1]) / "awake", sys.argv[2:]
awaited = int(arguments[arguments.index("-w") + 1])
part = awake.with_name("awake.part")
part.write_text(" ".join(arguments))
part.replace(awake)
while os.getppid() == awaited:
    time.sleep(0.05)
awake.unlink()
