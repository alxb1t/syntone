"""`rented_app.py`, which the browser test of the whole path starts: it leaves nothing behind,
however it ends, and no other machine can be reached from its app."""

import json
import os
import signal
import subprocess
import sys
from collections.abc import Callable, Iterator
from pathlib import Path

import httpx2
import pytest

from other_process import helper_of
from rented_app import TESTS, alone, outside
from servers import come_by
from session_scenarios import stored, until
from syntone.gpu.runpod.prices import GPUS
from test_real_app import BATCH, TRACK

type Script = subprocess.Popen[str]


@pytest.fixture
def script(tmp_path: Path) -> Iterator[Script]:
    paths = os.pathsep.join([str(TESTS), str(TESTS.parent / "image")])
    with subprocess.Popen(
        [sys.executable, TESTS / "rented_app.py", tmp_path],
        env=os.environ | {"PYTHONPATH": paths},
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    ) as script:
        yield script


def said(script: Script, change: str | None = None) -> dict:
    if change is not None:
        assert script.stdin
        script.stdin.write(f"{change}\n")
        script.stdin.flush()
    assert script.stdout
    return json.loads(script.stdout.readline())


def processes(folder: Path) -> list[str]:
    """Those that have the folder in their command, and the one that holds the GPU."""
    run = subprocess.run(["ps", "-axww", "-o", "pid,command"], capture_output=True, text=True)
    helper = str(helper_of(folder / "music"))
    return [
        line
        for line in run.stdout.splitlines()
        if (str(folder) in line or line.split()[0] == helper) and "defunct" not in line
    ]


@pytest.mark.parametrize(
    "end",
    [
        lambda script: script.stdin.close(),
        lambda script: script.send_signal(signal.SIGTERM),
        lambda script: script.kill(),
    ],
    ids=["its stdin ends", "it is told to end", "it is killed"],
)
def test_however_it_ends_in_the_middle_of_a_batch_no_process_and_no_pod_is_left(
    script: Script, tmp_path: Path, end: Callable[[Script], None]
) -> None:
    app = come_by(said(script)["link"])
    tracks = [TRACK | {"prompt": "takes a minute"}]
    assert app.post("/api/session", json=BATCH | {"tracks": tracks}).is_success
    until(lambda: stored(tmp_path / "music").steps[-1].name == "making", 60)
    (rented,) = said(script, "{}")["rented"]
    assert rented == {"gpu": GPUS[0], "stops_after": rented["stops_after"], "deleted": False}
    assert len(processes(tmp_path)) >= 5  # the two of the script, the app, the helper, the pod

    end(script)

    assert script.stdout
    last = json.loads(script.stdout.read())  # until every process has let go of it
    assert last["rented"] == [rented | {"deleted": True}]
    assert last["outside"] == []
    until(lambda: not processes(tmp_path))


def test_what_runpod_says_of_its_gpus_can_be_changed(script: Script) -> None:
    address = said(script)["address"]
    cards = {GPUS[0]: {"in_stock": False}, GPUS[1]: {"price": 0.21}}

    heard = said(script, json.dumps({"cards": cards}))["heard"]

    offers = httpx2.get(f"{address}/api/offers").json()["offers"]
    assert [(offer["price"], offer["in_stock"]) for offer in offers] == [
        (0.25, False),
        (0.21, True),
        (0.28, True),
        (0.69, True),
        (0.79, True),
        (0.89, True),
    ]
    assert len(said(script, "{}")["heard"]) == len(heard) + len(GPUS)


@pytest.mark.parametrize("proxy", ["", "http://127.0.0.1:9"])
def test_a_program_that_is_alone_reaches_no_other_machine_and_the_try_is_kept(
    tmp_path: Path, proxy: str
) -> None:
    """Started as the helper is, which asks RunPod for a GPU. No such address exists."""
    ask = "import urllib.request; urllib.request.urlopen('https://runpod.invalid/v2/pods')"

    run = subprocess.run(
        [sys.executable, "-P", "-c", ask],
        env=os.environ | {"HTTPS_PROXY": proxy, "https_proxy": proxy} | alone(tmp_path),
        capture_output=True,
        text=True,
    )

    host = "127.0.0.1" if proxy else "runpod.invalid"
    assert f"{host} is another machine" in run.stderr
    assert outside(tmp_path) == [host]
