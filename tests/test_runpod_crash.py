"""Whoever dies, and whenever: the GPU is released, and what was copied is whole.

The server is a process of its own here, and ended with a signal that it cannot catch.
"""

import json
import os
import signal
import subprocess
import sys
import time
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, replace
from pathlib import Path
from threading import Event

import pytest

from fake_runpod import KEY, FakeRunPod
from gpu_contract import rent
from other_process import OtherServer, helper_of, wait_until
from syntone.gpu import GpuFailed, NotReleased
from syntone.gpu.runpod import IMAGE, KEEP_AWAKE, RunPodGpu
from syntone.gpu.runpod.turn import Turn, at_work, may_be_rented
from test_runpod_scenarios import BATCH, whole

NewServer = Callable[..., OtherServer]


@pytest.fixture
def new_server(runpod: FakeRunPod, gpu: RunPodGpu, folder: Path) -> Iterator[NewServer]:
    """With the same music folder as `gpu`. None outlives the test."""
    servers: list[OtherServer] = []

    def new_server(**shrunk: float) -> OtherServer:
        servers.append(OtherServer(folder, runpod.url, **shrunk))
        return servers[-1]

    yield new_server
    for server in servers:
        server.end()


def is_there(process: int) -> bool:
    try:
        os.kill(process, 0)
    except ProcessLookupError:
        return False
    return True


def late(runpod: FakeRunPod) -> None:
    """The GPU that was asked for comes only once somebody has looked whether there is one."""
    runpod.listed.clear()
    runpod.listed.wait(30)


def start_a_long_track(server: OtherServer, runpod: FakeRunPod) -> None:
    """The GPU makes it for longer than any test takes."""
    server.start("make", replace(BATCH[-1], prompt="takes a minute"))
    wait_until(lambda: "this one takes a minute" in runpod.created[-1].log())


def test_a_server_killed_mid_batch_leaves_no_gpu_and_the_finished_tracks(
    runpod: FakeRunPod, gpu: RunPodGpu, new_server: NewServer, folder: Path, tmp_path: Path
) -> None:
    server = new_server()
    server.do("rent")
    for order in BATCH[:2]:
        server.do("make", order)
        server.do("copy", order.id, tmp_path / f"{order.id}.flac")
    start_a_long_track(server, runpod)
    server.end(signal.SIGKILL)

    wait_until(lambda: not runpod.pods)
    assert whole(tmp_path) == [order.id for order in BATCH[:2]]


def test_a_server_killed_while_it_copies_leaves_no_half_file(
    runpod: FakeRunPod, gpu: RunPodGpu, new_server: NewServer, folder: Path, tmp_path: Path
) -> None:
    server = new_server()
    server.do("rent")
    server.do("make", BATCH[0])
    before = set(folder.rglob("*"))
    runpod.stall_the_tunnel()
    server.start("copy", BATCH[0].id, tmp_path / "track.flac")
    wait_until(lambda: runpod.stalled)
    server.end(signal.SIGKILL)
    assert not list(tmp_path.iterdir())

    wait_until(lambda: not runpod.pods)
    RunPodGpu(
        KEY, folder, may_rent=True, api=runpod.url
    ).release()  # what the next process does first
    assert set(folder.rglob("*")) <= before


@dataclass
class Moment:
    """When the server dies: what makes RunPod take its time there, and how it is noticed."""

    faults: dict[str, object]
    comes: Callable[[FakeRunPod], Event]
    rented: int  # the GPUs that RunPod gave until the end


@pytest.mark.parametrize(
    "moment",
    [
        pytest.param(
            Moment({"slow_reads": 1}, lambda runpod: runpod.listing, 0), id="before a GPU"
        ),
        pytest.param(Moment({"slow": 1}, lambda runpod: runpod.creating, 1), id="asking for one"),
        pytest.param(
            Moment({"unreachable": True}, lambda runpod: runpod.waited_for, 1), id="waiting for SSH"
        ),
        pytest.param(
            Moment({"program_ends": "it ended"}, lambda runpod: runpod.deleting, 1),
            id="releasing already",
        ),
    ],
)
def test_a_server_killed_while_it_rents_leaves_no_gpu(
    runpod: FakeRunPod, gpu: RunPodGpu, new_server: NewServer, folder: Path, moment: Moment
) -> None:
    for name, value in moment.faults.items():
        setattr(runpod.faults, name, value)
    killed = Event()
    runpod.at_a_delete = lambda: killed.wait(30)
    server = new_server(LOOKING=0.2)
    server.start("rent")
    assert moment.comes(runpod).wait(30)
    server.end(signal.SIGKILL)
    killed.set()

    wait_until(lambda: not at_work(folder))
    assert len(runpod.created) == moment.rented
    assert not runpod.pods
    assert not may_be_rented(folder)


@pytest.mark.parametrize("task", ["", '{"key": "rpa_', "{}"])
def test_a_server_killed_before_its_helper_has_the_whole_task_leaves_nothing(
    runpod: FakeRunPod, folder: Path, task: str
) -> None:
    helper = subprocess.run(
        [sys.executable, "-m", "syntone.gpu.runpod"], input=task, capture_output=True, text=True
    )
    assert (helper.returncode, helper.stdout, helper.stderr) == (0, "", "")
    assert not runpod.listing.is_set()


@pytest.mark.parametrize("number", [signal.SIGINT, signal.SIGTERM, signal.SIGHUP])
def test_the_terminal_ends_the_server_and_the_helper_releases(
    runpod: FakeRunPod, gpu: RunPodGpu, new_server: NewServer, folder: Path, number: signal.Signals
) -> None:
    server = new_server()
    server.do("rent")
    start_a_long_track(server, runpod)
    server.end(number)

    wait_until(lambda: not runpod.pods)


def test_when_nobody_is_there_the_helper_releases_until_it_is_confirmed(
    runpod: FakeRunPod, gpu: RunPodGpu, new_server: NewServer, folder: Path
) -> None:
    server = new_server(PAUSE=0.1)
    server.do("rent")
    runpod.faults.unconfirmed_releases = 3
    server.end(signal.SIGKILL)

    wait_until(lambda: not runpod.pods)
    wait_until(lambda: not may_be_rented(folder))
    assert runpod.deletes == 4


def test_a_server_killed_after_a_release_that_failed_is_not_needed_either(
    runpod: FakeRunPod, gpu: RunPodGpu, new_server: NewServer, folder: Path
) -> None:
    server = new_server(PAUSE=0.1)
    server.do("rent")
    runpod.faults.unconfirmed_releases = 2
    server.start("release")
    assert server.says().startswith("NotReleased")
    assert runpod.deletes == 1  # as long as somebody is there, they say when it is tried again
    server.end(signal.SIGKILL)

    wait_until(lambda: not runpod.pods)
    assert runpod.deletes == 3


def test_the_helper_gives_up_once_the_gpu_has_stopped_itself_and_the_next_release_goes_on(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path
) -> None:
    runpod.leave_behind(folder, IMAGE)
    Turn(folder).stops = time.time() - 1
    runpod.faults.unconfirmed_releases = 1000
    known = {"folder": str(folder), "key": KEY, "api": runpod.url, "image": IMAGE}
    timings = {"settling": 30, "pause": 0.1, "keep_awake": False}
    subprocess.run(  # it says the end of its stdin at once, as a server that is killed does
        [sys.executable, "-m", "syntone.gpu.runpod"],
        input=json.dumps(known | timings) + "\n",
        capture_output=True,
        text=True,
        timeout=30,
        check=True,
    )
    assert runpod.pods
    assert may_be_rented(folder)

    runpod.faults.unconfirmed_releases = 0
    gpu.release()
    assert not runpod.pods


def test_a_new_server_waits_for_the_helper_of_the_old_one(
    runpod: FakeRunPod, gpu: RunPodGpu, new_server: NewServer, folder: Path
) -> None:
    server = new_server()
    server.do("rent")
    old, goes_on = helper_of(folder), Event()
    runpod.at_a_delete = lambda: goes_on.wait(30)
    server.end(signal.SIGKILL)
    assert runpod.deleting.wait(30)

    with pytest.raises(NotReleased):
        rent(gpu)
    with ThreadPoolExecutor() as threads:
        releasing = threads.submit(gpu.release)
        wait_until(lambda: helper_of(folder) != old)
        goes_on.set()
        assert releasing.exception(30) is None
    assert not runpod.pods
    assert runpod.deletes == 1  # the new one had nothing left to do


def test_a_release_waits_for_a_helper_that_may_be_about_to_rent(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path
) -> None:
    (folder / ".gpunit").mkdir()
    another = Turn(folder)  # as the helper has it before gpunit writes its first file
    assert another.take()
    with ThreadPoolExecutor() as threads:
        releasing = threads.submit(gpu.release)
        wait_until(lambda: (folder / ".gpunit/log").exists())
        assert not releasing.done()
        another.give()
        assert releasing.exception(30) is None
    assert not runpod.listing.is_set()


def test_a_new_server_can_release_while_the_helper_of_the_old_one_pauses(
    runpod: FakeRunPod, gpu: RunPodGpu, new_server: NewServer, folder: Path
) -> None:
    server = new_server(PAUSE=60)
    server.do("rent")
    old = helper_of(folder)
    runpod.faults.unconfirmed_releases = 2
    server.end(signal.SIGKILL)
    wait_until(lambda: runpod.faults.unconfirmed_releases == 1)

    with pytest.raises(NotReleased):
        rent(gpu)
    with pytest.raises(NotReleased):
        gpu.release()
    gpu.release()
    assert not runpod.pods
    os.kill(old, signal.SIGKILL)  # it pauses still


def test_the_helper_of_the_old_server_leaves_the_gpu_of_the_new_one_alone(
    runpod: FakeRunPod, gpu: RunPodGpu, new_server: NewServer, folder: Path
) -> None:
    server = new_server(PAUSE=2)
    server.do("rent")
    old = helper_of(folder)
    runpod.faults.unconfirmed_releases = 1
    server.end(signal.SIGKILL)
    wait_until(lambda: not runpod.faults.unconfirmed_releases)

    gpu.release()
    rent(gpu)
    wait_until(lambda: not is_there(old))
    gpu.make(BATCH[0])


def test_two_servers_that_rent_at_once_get_one_gpu(
    runpod: FakeRunPod, gpu: RunPodGpu, new_server: NewServer
) -> None:
    server = new_server()
    server.start("make", BATCH[0])  # an answer: it has started, and rents as soon as it is told to
    assert server.says().startswith("NotRented")

    with ThreadPoolExecutor() as threads:
        server.start("rent")
        renting = threads.submit(rent, gpu)
        theirs, ours = server.says(), renting.exception(60)
    assert len(runpod.created) == 1
    if theirs == "done":
        assert isinstance(ours, NotReleased)
    else:
        assert ours is None
        assert theirs.startswith("NotReleased")


@pytest.mark.parametrize("number", [signal.SIGINT, signal.SIGTERM, signal.SIGHUP, signal.SIGKILL])
def test_a_helper_that_is_ended_ends_the_action_and_the_gpu_can_be_released(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, number: signal.Signals
) -> None:
    rent(gpu)
    with ThreadPoolExecutor() as threads:
        making = threads.submit(gpu.make, replace(BATCH[0], prompt="takes a minute"))
        wait_until(lambda: "this one takes a minute" in runpod.created[0].log())
        os.kill(helper_of(folder), number)
        assert isinstance(making.exception(10), GpuFailed)
    if number != signal.SIGKILL:  # it can do its work first
        wait_until(lambda: not runpod.pods)
    gpu.release()
    assert not runpod.pods
    rent(gpu)


@pytest.mark.parametrize("next_process", [False, True])
def test_a_helper_killed_while_it_asks_for_a_gpu_leaves_none(
    runpod: FakeRunPod,
    gpu: RunPodGpu,
    folder: Path,
    next_process: bool,
) -> None:
    """RunPod goes on with what it was asked for."""
    runpod.at_a_create = lambda: late(runpod)
    with ThreadPoolExecutor() as threads:
        renting = threads.submit(rent, gpu)
        assert runpod.creating.wait(30)
        os.kill(helper_of(folder), signal.SIGKILL)
        assert isinstance(renting.exception(10), GpuFailed)
    assert not runpod.created
    (RunPodGpu(KEY, folder, may_rent=True, api=runpod.url) if next_process else gpu).release()

    assert len(runpod.created) == 1
    assert not runpod.pods


def test_a_gpu_that_never_comes_is_not_waited_for_without_end(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("syntone.gpu.runpod.SETTLING", 2)
    runpod.at_a_create = lambda: os.kill(helper_of(folder), signal.SIGKILL)
    for card in runpod.cards.values():
        card.in_stock = False
    with pytest.raises(GpuFailed):
        rent(gpu)
    gpu.release()
    assert not runpod.created


def test_a_helper_that_is_to_end_while_it_asks_for_a_gpu_waits_for_the_answer(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path
) -> None:
    runpod.faults.slow = 1
    with ThreadPoolExecutor() as threads:
        renting = threads.submit(rent, gpu)
        assert runpod.creating.wait(30)
        os.kill(helper_of(folder), signal.SIGTERM)
        assert isinstance(renting.exception(30), GpuFailed)
    assert len(runpod.created) == 1
    assert not runpod.pods


def test_a_gpu_that_runpod_gave_without_an_answer_is_released(
    runpod: FakeRunPod, gpu: RunPodGpu
) -> None:
    runpod.faults.unanswered = True
    runpod.at_a_create = lambda: late(runpod)
    with pytest.raises(GpuFailed, match="got no answer"):
        rent(gpu)
    gpu.release()
    assert len(runpod.created) == 1
    assert not runpod.pods


def test_a_gpu_that_broke_is_noticed_also_while_its_release_is_not_confirmed(
    runpod: FakeRunPod, gpu: RunPodGpu, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("syntone.gpu.runpod.LOOKING", 0.2)
    rent(gpu)
    runpod.faults.unconfirmed_releases = 1
    runpod.created[0].process.kill()
    for _ in range(2):
        with pytest.raises(GpuFailed, match="the program on it has ended"):
            gpu.make(BATCH[0])
    assert runpod.pods
    gpu.release()
    assert not runpod.pods


def test_a_mac_stays_awake_from_before_the_gpu_until_the_release_is_confirmed(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("syntone.gpu.runpod.KEEP_AWAKE", True)
    runpod.at_a_create = lambda: wait_until(lambda: runpod.awake)
    rent(gpu)
    assert runpod.awake == f"-i -w {helper_of(folder)}"  # `-i`: a closed lid still sleeps

    runpod.faults.unconfirmed_releases = 1
    with pytest.raises(NotReleased):
        gpu.release()
    assert runpod.awake
    gpu.release()
    wait_until(lambda: not runpod.awake)


def test_a_mac_does_not_stay_awake_for_a_helper_that_was_killed(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("syntone.gpu.runpod.KEEP_AWAKE", True)
    rent(gpu)
    wait_until(lambda: runpod.awake)
    os.kill(helper_of(folder), signal.SIGKILL)
    wait_until(lambda: not runpod.awake)


def test_nothing_is_run_to_stay_awake_on_another_system(
    runpod: FakeRunPod, gpu: RunPodGpu, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert (sys.platform == "darwin") == KEEP_AWAKE
    monkeypatch.setattr("syntone.gpu.runpod.KEEP_AWAKE", False)
    rent(gpu)
    gpu.make(BATCH[0])
    assert not runpod.awake
