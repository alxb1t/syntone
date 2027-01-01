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
from dataclasses import dataclass
from pathlib import Path
from threading import Event

import pytest

from fake_runpod import KEY, FakeRunPod
from gpu_contract import rent
from other_process import OtherServer, helper_of, wait_until
from syntone.gpu import CannotRent, GpuFailed, NotReleased
from syntone.gpu.runpod import IMAGE, KEEP_AWAKE, RunPodGpu
from syntone.gpu.runpod.turn import Turn, at_work, may_be_rented
from test_runpod_scenarios import BATCH, LONG, whole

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


def comes_late(runpod: FakeRunPod, folder: Path, *, began: float) -> None:
    """The same, and the call for it is under way for so many seconds already."""
    pending = folder / ".gpunit/pending"
    marked = pending.stat().st_mtime - began
    os.utime(pending, (marked, marked))
    late(runpod)


def start_a_long_track(server: OtherServer, runpod: FakeRunPod) -> None:
    server.start("make", LONG)
    wait_until(lambda: runpod.busy)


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
    next_process = RunPodGpu(KEY, folder, may_rent=True, api=runpod.url)
    next_process.release()  # what it does first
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


def left_alone(runpod: FakeRunPod, folder: Path, *, set_forward: float = 0) -> None:
    """A helper for what the music folder says is rented, and no server: it is told the end of its
    stdin at once, as by a server that is killed. Back once the helper has ended. `set_forward`:
    by so many seconds its time of day is not the one at which the GPU was rented."""
    known = {"folder": str(folder), "key": KEY, "api": runpod.url, "image": IMAGE}
    timings = {"settling": 30, "pause": 0.1, "keep_awake": False}
    subprocess.run(
        [sys.executable, Path(__file__).with_name("helper_set.py"), str(set_forward)],
        input=json.dumps(known | timings) + "\n",
        capture_output=True,
        text=True,
        timeout=30,
        check=True,
    )


@pytest.mark.parametrize("count", range(1, 7))  # three signals, each set twice
def test_a_helper_that_is_ended_while_it_begins_does_not_say_that_it_has_released(
    runpod: FakeRunPod, folder: Path, count: int
) -> None:
    runpod.leave_behind(folder, IMAGE)
    known = {"folder": str(folder), "key": KEY, "api": runpod.url, "image": IMAGE, "known": True}
    timings = {"settling": 30, "pause": 0.1, "keep_awake": False}

    helper = subprocess.run(
        [sys.executable, Path(__file__).with_name("helper_ended.py"), str(count)],
        input=json.dumps(known | timings) + "\n",
        capture_output=True,
        text=True,
        timeout=30,
    )

    assert ('"released": true' in helper.stdout) == (not runpod.pods)


@pytest.mark.parametrize("set_forward", [0, -2 * 3600])
def test_the_helper_gives_up_once_the_gpu_has_stopped_itself_and_the_next_release_goes_on(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, set_forward: float
) -> None:
    runpod.leave_behind(folder, IMAGE)
    Turn(folder).stops_in(-1)
    runpod.faults.unconfirmed_releases = 1000

    left_alone(runpod, folder, set_forward=set_forward)

    assert runpod.deletes == 1
    assert runpod.pods
    assert may_be_rented(folder)
    runpod.faults.unconfirmed_releases = 0
    gpu.release()
    assert not runpod.pods


def test_a_time_of_day_that_is_set_forward_does_not_make_the_helper_give_up_early(
    runpod: FakeRunPod, folder: Path
) -> None:
    """The GPU runs for an hour still. Until it stops is counted on the clock that goes on while the
    computer sleeps, and that nobody sets."""
    runpod.leave_behind(folder, IMAGE)
    Turn(folder).stops_in(3600)
    runpod.faults.unconfirmed_releases = 3

    left_alone(runpod, folder, set_forward=2 * 3600)

    assert runpod.deletes == 4
    assert not runpod.pods
    assert not may_be_rented(folder)


def test_after_a_new_start_of_the_computer_the_time_of_day_says_when_the_gpu_stops(
    folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The clock that nobody sets begins anew then."""
    (folder / ".gpunit").mkdir()
    Turn(folder).stops_in(3600)
    assert Turn(folder).left == pytest.approx(3600, abs=60)
    right = time.time

    monkeypatch.setattr(time, "clock_gettime", lambda _: 5.0)
    assert Turn(folder).left == pytest.approx(3600, abs=60)
    monkeypatch.setattr(time, "time", lambda: right() + 3601)
    assert Turn(folder).left < 0


def test_a_stop_time_counts_on_the_clock_that_nobody_sets_from_the_moment_it_is_noted(
    folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Also in the same second, whatever is rounded: else a helper that is quick goes by the time
    of day."""
    (folder / ".gpunit").mkdir()
    right = time.time
    monkeypatch.setattr(time, "clock_gettime", lambda _: 1000.7)
    Turn(folder).stops_in(-1)

    monkeypatch.setattr(time, "time", lambda: right() - 2 * 3600)

    assert Turn(folder).left < 0


def test_a_stop_time_that_an_older_syntone_wrote_down_is_still_read(folder: Path) -> None:
    """It is a time of day alone."""
    (folder / ".gpunit").mkdir()
    (folder / ".gpunit/turn").write_text(f"{time.time() + 600:20.0f}\n")
    assert Turn(folder).left == pytest.approx(600, abs=60)

    (folder / ".gpunit/turn").write_text(f"{time.time() - 1:20.0f}\n")
    assert Turn(folder).left < 0


def test_a_helper_left_alone_with_a_gpu_that_may_be_lost_does_not_go_on_for_ever(
    runpod: FakeRunPod, gpu: RunPodGpu, new_server: NewServer, folder: Path, tmp_path: Path
) -> None:
    """Nothing here says when such a GPU stops itself. It is taken to run for a day: here, for a
    second."""
    runpod.leave_behind(tmp_path, IMAGE)
    runpod.faults.unread_lists = 1_000_000
    server = new_server(PAUSE=0.05, LOST=1)
    server.start("release what may be lost")
    assert server.says().startswith("NotReleased")
    helper = helper_of(folder)
    assert is_there(helper)

    server.end(signal.SIGKILL)

    wait_until(lambda: not is_there(helper))
    assert runpod.pods
    assert "the GPU has stopped itself by now" in (folder / ".gpunit/log").read_text()
    runpod.faults.unread_lists = 0
    RunPodGpu(KEY, folder, api=runpod.url).release(lost=True)
    assert not runpod.pods


def test_a_gpu_that_may_be_lost_is_not_taken_to_run_for_a_new_day_at_each_start(
    runpod: FakeRunPod, folder: Path, tmp_path: Path
) -> None:
    """As with a key that RunPod does not accept any more. The day ends, and with it what keeps the
    computer awake; the release is tried all the same."""
    runpod.leave_behind(tmp_path, IMAGE)
    runpod.faults.unread_lists = 1_000_000

    def start() -> RunPodGpu:
        gpu = RunPodGpu(KEY, folder, api=runpod.url)
        with pytest.raises(NotReleased):
            gpu.release(lost=True)
        os.kill(helper_of(folder), signal.SIGKILL)
        wait_until(lambda: gpu._helper and gpu._helper.over)
        return gpu

    start()
    assert Turn(folder).left > 3600
    for left in 600, -1:
        Turn(folder).stops_in(left)
        gpu = start()
        assert Turn(folder).left <= left + 1  # it is noted in whole seconds

    runpod.faults.unread_lists = 0
    gpu.release()
    assert not runpod.pods
    assert not may_be_rented(folder)


def test_a_helper_left_alone_with_a_lost_gpu_does_not_go_by_the_stop_time_of_an_older_one(
    runpod: FakeRunPod, gpu: RunPodGpu, new_server: NewServer, folder: Path, tmp_path: Path
) -> None:
    """Once it has found the GPU the folder knows of it, but not when it stops."""
    (folder / ".gpunit").mkdir()
    Turn(folder).stops_in(-7 * 24 * 3600)
    runpod.leave_behind(tmp_path, IMAGE)
    runpod.faults.unconfirmed_releases = 4
    server = new_server(PAUSE=0.05)
    server.start("release what may be lost")
    assert server.says().startswith("NotReleased")
    assert may_be_rented(folder)
    assert Turn(folder).left > 3600  # for a later helper, too

    server.end(signal.SIGKILL)

    wait_until(lambda: not runpod.pods)
    assert runpod.deletes == 5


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
        making = threads.submit(gpu.make, LONG)
        wait_until(lambda: runpod.busy)
        os.kill(helper_of(folder), number)
        assert isinstance(making.exception(10), GpuFailed)
    if number != signal.SIGKILL:  # it can do its work first
        wait_until(lambda: not runpod.pods)
    gpu.release()
    assert not runpod.pods
    rent(gpu)


@pytest.mark.parametrize("next_process", [False, True])
@pytest.mark.parametrize("began", [0, 55])
def test_a_helper_killed_while_it_asks_for_a_gpu_leaves_none(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, next_process: bool, began: float
) -> None:
    """RunPod goes on with what it was asked for."""
    runpod.at_a_create = lambda: comes_late(runpod, folder, began=began)
    with ThreadPoolExecutor() as threads:
        renting = threads.submit(rent, gpu)
        assert runpod.creating.wait(30)
        os.kill(helper_of(folder), signal.SIGKILL)
        assert isinstance(renting.exception(10), GpuFailed)
    assert not runpod.created
    (RunPodGpu(KEY, folder, may_rent=True, api=runpod.url) if next_process else gpu).release()

    assert len(runpod.created) == 1
    assert not runpod.pods


@pytest.mark.parametrize("releasing_since", ["the rental", "a new process"])
def test_a_helper_killed_before_runpod_has_listed_what_is_rented_has_not_confirmed_the_release(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, releasing_since: str
) -> None:
    if releasing_since == "the rental":
        rent(gpu)
    else:
        runpod.leave_behind(folder, IMAGE)
    runpod.faults.slow_reads = 2
    runpod.listing.clear()
    with ThreadPoolExecutor() as threads:
        releasing = threads.submit(gpu.release)
        assert runpod.listing.wait(30)
        os.kill(helper_of(folder), signal.SIGKILL)
        assert isinstance(releasing.exception(30), NotReleased)
    runpod.faults.slow_reads = 0
    gpu.release()


def test_a_helper_killed_before_runpod_has_listed_what_may_be_lost_has_not_confirmed_the_release(
    runpod: FakeRunPod, folder: Path, tmp_path: Path
) -> None:
    """The folder has nothing of that GPU, so nothing in it says that one is rented still."""
    runpod.leave_behind(tmp_path, IMAGE)
    gpu, listed = RunPodGpu(KEY, folder, api=runpod.url), Event()
    runpod.at_a_list = lambda: listed.wait(30)
    with ThreadPoolExecutor() as threads:
        releasing = threads.submit(gpu.release, lost=True)
        assert runpod.listing.wait(30)
        os.kill(helper_of(folder), signal.SIGKILL)
        refused = releasing.exception(30)
    listed.set()

    assert isinstance(refused, NotReleased)
    assert str(refused) == (
        "The GPU is not released: the program that releases it was ended by signal 9."
    )
    assert runpod.pods
    gpu.release()  # it is not forgotten that one may be lost
    assert not runpod.pods


def test_a_helper_that_cannot_begin_to_rent_has_rented_nothing_and_says_why(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path
) -> None:
    (folder / ".gpunit/turn").mkdir(parents=True)
    with pytest.raises(CannotRent, match=r"No GPU can be rented: the file \.gpunit/turn .*: Is a"):
        rent(gpu)
    gpu.release()  # there is nothing to ask for
    assert not any("/pods" in call for call in runpod.heard)

    (folder / ".gpunit/turn").rmdir()
    rent(gpu)


ENDED = "The GPU is not released: the program that releases it has ended"


@pytest.mark.parametrize(
    ("does", "says"),
    [
        ("", f"{ENDED} without a word."),  # an older one, that has released it or not
        ("echo 'No module named gpunit.' >&2; exit 1", f"{ENDED}: No module named gpunit."),
        ("exit 3", f"{ENDED} without a word."),
        (
            "kill -9 $$",
            "The GPU is not released: the program that releases it was ended by signal 9.",
        ),
        ("""printf '{"released": tr'""", f"{ENDED} without a word."),  # it broke off in the middle
        ("""echo '{"released": "perhaps"}'""", f"{ENDED} without a word."),
        ("echo '[]'; echo released", f"{ENDED} without a word."),
        (
            """echo '{"released": false, "why": "RunPod gave no answer"}'""",
            "The GPU is not released: RunPod gave no answer.",
        ),
    ],
)
def test_a_helper_that_ends_in_any_way_but_by_saying_so_has_not_confirmed_the_release(
    runpod: FakeRunPod, folder: Path, tmp_path: Path, does: str, says: str
) -> None:
    helper = tmp_path / "helper"
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(sys, "executable", str(helper))
        helper.write_text(f"#!/bin/sh\nread task\nread asked\n{does}\n")
        helper.chmod(0o755)
        gpu = RunPodGpu(KEY, folder, api=runpod.url)
        for lost in True, False:
            with pytest.raises(NotReleased) as refused:
                gpu.release(lost=lost)
            assert str(refused.value).startswith(says)
            wait_until(lambda: gpu._helper and gpu._helper.over)

        helper.write_text("""#!/bin/sh\nread task\nread asked\necho '{"released": true}'\n""")
        gpu.release()
        gpu.release()
    assert not runpod.heard


@pytest.mark.skipif(not Path("/dev/full").exists(), reason="this system has no full disk to give")
def test_a_pod_that_only_a_helper_knew_of_is_not_forgotten_when_that_is_killed(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, tmp_path: Path
) -> None:
    """It had found the pod at RunPod, and could not note it in the folder: the disk is full."""
    (folder / ".gpunit").mkdir()
    (folder / ".gpunit/pending").symlink_to("/no/such/folder/file")
    runpod.leave_behind(tmp_path, IMAGE)
    with pytest.raises(NotReleased, match="does not know"):
        rent(gpu)
    helper = helper_of(folder)
    os.kill(helper, signal.SIGKILL)
    wait_until(lambda: gpu._helper and gpu._helper.over)
    assert not may_be_rented(folder)

    gpu.release()

    assert not runpod.pods


@pytest.mark.skipif(not Path("/dev/full").exists(), reason="this system has no full disk to give")
def test_a_helper_that_cannot_write_its_log_goes_on_releasing(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path
) -> None:
    """The tracks can fill the disk that the log is on."""
    runpod.leave_behind(folder, IMAGE)
    runpod.faults.unconfirmed_releases = 2
    runpod.faults.unread_lists = 1
    known = {"folder": str(folder), "key": KEY, "api": runpod.url, "image": IMAGE}
    timings = {"settling": 30, "pause": 0.1, "keep_awake": False}
    with Path("/dev/full").open("w") as full:
        subprocess.run(
            [sys.executable, "-m", "syntone.gpu.runpod"],
            input=json.dumps(known | timings) + "\n",
            stdout=subprocess.DEVNULL,
            stderr=full,
            text=True,
            timeout=30,
        )
    assert not runpod.pods
    assert not may_be_rented(folder)


def test_a_gpu_is_released_also_when_the_music_folder_is_gone(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path
) -> None:
    rent(gpu)
    moved = folder.with_name("moved")
    folder.rename(moved)

    gpu.release()

    assert not runpod.pods
    assert not folder.exists()
    with pytest.raises(CannotRent, match="^The music folder cannot be used: No such file"):
        rent(gpu)
    assert not folder.exists()
    assert len(runpod.created) == 1
    moved.rename(folder)
    gpu.release()  # which finds the files of the first one
    assert not may_be_rented(folder)


def test_a_gpu_that_never_comes_is_not_waited_for_without_end(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("syntone.gpu.runpod.SETTLING", 2)
    runpod.at_a_create = lambda: os.kill(helper_of(folder), signal.SIGKILL)
    runpod.sell_out()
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


def test_a_gpu_that_broke_is_lost_for_the_same_reason_again_and_again(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("syntone.gpu.runpod.LOOKING", 0.2)
    rent(gpu)
    runpod.created[0].process.kill()
    wait_until(lambda: gpu._helper and gpu._helper.over)
    for _ in range(3):
        with pytest.raises(GpuFailed, match="the program on it has ended"):
            gpu.make(BATCH[0])
        with pytest.raises(GpuFailed, match="the program on it has ended"):
            gpu.copy(BATCH[0].id, folder / "track.flac")


def test_a_program_on_the_gpu_that_was_killed_says_so(
    runpod: FakeRunPod, gpu: RunPodGpu, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The number is all there is to see of a GPU that ran out of memory."""
    monkeypatch.setattr("syntone.gpu.runpod.LOOKING", 0.2)
    rent(gpu)
    runpod.created[0].process.kill()
    with pytest.raises(GpuFailed) as lost:
        gpu.make(BATCH[0])
    assert str(lost.value) == "The GPU failed: the program on it has ended: the command exited 137."


def test_a_helper_that_is_ended_and_cannot_release_the_gpu_says_who_ended_it(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path
) -> None:
    rent(gpu)
    runpod.faults.unconfirmed_releases = 1
    with ThreadPoolExecutor() as threads:
        making = threads.submit(gpu.make, LONG)
        wait_until(lambda: runpod.busy)
        os.kill(helper_of(folder), signal.SIGTERM)
        assert "somebody has ended the program that holds it" in str(making.exception(10))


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


@pytest.mark.parametrize("known", [True, False], ids=["a rental", "one that may be lost"])
def test_a_mac_may_sleep_once_the_gpu_should_have_stopped_while_its_release_is_tried_on(
    runpod: FakeRunPod,
    gpu: RunPodGpu,
    folder: Path,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    known: bool,
) -> None:
    """These tries go on until the release is confirmed, which can take days."""
    monkeypatch.setattr("syntone.gpu.runpod.KEEP_AWAKE", True)
    if known:
        rent(gpu)
    else:
        monkeypatch.setattr("syntone.gpu.runpod.LOST", 2)
        runpod.leave_behind(tmp_path, IMAGE)
    runpod.faults.unread_lists = 1_000_000
    with pytest.raises(NotReleased):
        gpu.release(lost=not known)
    wait_until(lambda: runpod.awake)  # the GPU may run still
    helper = helper_of(folder)

    if known:
        Turn(folder).stops_in(-1)
    else:
        time.sleep(2)  # the whole time for which a lost one is taken to run here

    with pytest.raises(NotReleased):
        gpu.release(lost=not known)
    wait_until(lambda: not runpod.awake)
    assert is_there(helper)  # and is asked again
    runpod.faults.unread_lists = 0
    gpu.release(lost=not known)
    assert not runpod.pods


def test_a_release_that_is_tried_for_ever_does_not_fill_the_log(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path
) -> None:
    rent(gpu)
    log = folder / ".gpunit/log"
    runpod.faults.unconfirmed_releases = 1_000_000
    said = []
    for _ in range(4):
        with pytest.raises(NotReleased):
            gpu.release()
        said.append(log.read_text())
    assert "answered HTTP 500" in said[1]
    assert said[1:] == [said[1]] * 3  # a try that goes as one before says nothing new

    runpod.faults.unread_lists = 1
    with pytest.raises(NotReleased):
        gpu.release()
    assert "no sweep was made" in log.read_text().removeprefix(said[1])


def test_a_log_that_has_grown_long_is_begun_anew_and_the_last_one_is_kept(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path
) -> None:
    """Each helper writes into it, and one that cannot begin is followed by the next."""
    runpod.leave_behind(folder, IMAGE)
    log, before = folder / ".gpunit/log", folder / ".gpunit/log.before"
    before.write_text("older still")
    log.write_text("a line\n" * 200_000)

    gpu.release()

    assert before.read_text() == "a line\n" * 200_000
    assert "the helper is process" in log.read_text()
    assert log.stat().st_size < 10_000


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
