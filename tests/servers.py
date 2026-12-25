"""The app as a process of its own, for tests that start it."""

import re
import subprocess

import httpx2
import pytest

from session_scenarios import until


def until_it_serves(process: subprocess.Popen[str]) -> tuple[str, str]:
    """Wait until the app is there and a session can begin. Gives its address, and all that it said
    until then."""
    said = ""
    assert process.stdout
    for line in process.stdout:
        said += line
        if found := re.search(r"Uvicorn running on (http://[\w.]+:\d+)", line):
            # Each start asks for a release first, and refuses a session until that is over.
            until(lambda: not httpx2.get(f"{found[1]}/api/session").json()["release"]["asking"])
            return found[1], said
    pytest.fail(f"it ended without saying where it is:\n{said}")
