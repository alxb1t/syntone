"""Whoever dies, and whenever: the GPU is released, and what was copied is whole.

The server is a process of its own here, and ended with a signal that it cannot catch.
"""

import signal
from dataclasses import replace
from pathlib import Path

from fake_runpod import KEY, FakeRunPod
from other_process import OtherServer, wait_until
from syntone.gpu.runpod import RunPodGpu
from test_runpod_scenarios import BATCH, whole


def start_a_long_track(server: OtherServer, runpod: FakeRunPod) -> None:
    """The GPU makes it for longer than any test takes."""
    server.start("make", replace(BATCH[-1], prompt="takes a minute"))
    wait_until(lambda: "this one takes a minute" in runpod.created[-1].log())


def test_a_server_killed_mid_batch_leaves_no_gpu_and_the_finished_tracks(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, tmp_path: Path
) -> None:
    server = OtherServer(folder, runpod.url)
    server.do("rent")
    for order in BATCH[:2]:
        server.do("make", order)
        server.do("copy", order.id, tmp_path / f"{order.id}.flac")
    start_a_long_track(server, runpod)
    server.end(signal.SIGKILL)

    wait_until(lambda: not runpod.pods)
    assert whole(tmp_path) == [order.id for order in BATCH[:2]]


def test_a_server_killed_while_it_copies_leaves_no_half_file(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, tmp_path: Path
) -> None:
    server = OtherServer(folder, runpod.url)
    server.do("rent")
    server.do("make", BATCH[0])
    before = set(folder.rglob("*"))
    runpod.stall_the_tunnel()
    server.start("copy", BATCH[0].id, tmp_path / "track.flac")
    wait_until(lambda: runpod.stalled)
    server.end(signal.SIGKILL)
    assert not list(tmp_path.iterdir())

    wait_until(lambda: not runpod.pods)
    RunPodGpu(KEY, folder, api=runpod.url).release()  # what the next process does first
    assert set(folder.rglob("*")) <= before
