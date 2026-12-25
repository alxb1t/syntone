"""The app as a process of its own, for tests that start it."""

import re
import subprocess

import pytest


def until_it_serves(process: subprocess.Popen[str]) -> tuple[str, str]:
    """Wait until the app is there. Gives its address, and all that it said until then."""
    said = ""
    assert process.stdout
    for line in process.stdout:
        said += line
        if found := re.search(r"Uvicorn running on (http://[\w.]+:\d+)", line):
            return found[1], said
    pytest.fail(f"it ended without saying where it is:\n{said}")
