"""The RunPod key goes to RunPod, in the header of a request, and shows nowhere else. The secret of
a rental goes there, too, with the request for its GPU, and to that GPU."""

import subprocess
import sys
from pathlib import Path

import pytest

from fake_runpod import KEY, FakeRunPod
from other_process import OtherServer, helper_of, wait_until
from syntone.gpu.runpod import RunPodGpu
from test_runpod_scenarios import BATCH


def everything_in(folder: Path) -> str:
    """The names and the bytes of all files, with those of music and of programs."""
    files = [file for file in folder.rglob("*") if file.is_file()]
    return "\n".join(f"{file} {file.read_bytes().decode(errors='ignore')}" for file in files)


def with_all_it_started(process: int) -> list[int]:
    listed = subprocess.run(["ps", "-axo", "pid=,ppid="], capture_output=True, text=True).stdout
    parents = [tuple(map(int, line.split())) for line in listed.splitlines()]
    found = [process]
    for one in found:  # it grows meanwhile
        found += [child for child, parent in parents if parent == one]
    return found


def seen_by_others(process: int) -> str:
    """What the system tells every program of the same user: the arguments and the environment."""
    if sys.platform == "linux":
        about = Path(f"/proc/{process}")
        return " ".join((about / part).read_text() for part in ("cmdline", "environ"))
    shown = ["ps", "-E", "-ww", "-o", "command=", "-p", str(process)]
    return subprocess.run(shown, capture_output=True, text=True).stdout


def test_a_whole_session_with_all_that_can_fail_shows_the_key_and_the_secrets_nowhere(
    runpod: FakeRunPod,
    gpu: RunPodGpu,
    folder: Path,
    monkeypatch: pytest.MonkeyPatch,
    capfd: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.setenv("RUNPOD_API_KEY", KEY)  # as an operator may have it, instead of in `.env`
    server = OtherServer(folder, runpod.url, KEEP_AWAKE=True)
    monkeypatch.delenv("RUNPOD_API_KEY")
    said: list[str] = []

    def does(action: str, *what: object) -> str:
        server.start(action, *what)
        said.append(server.says())
        return said[-1]

    try:
        runpod.faults.unread_lists = 1
        assert does("rent").startswith("CannotRent")
        runpod.faults.model_breaks = "there is no GPU here"
        assert does("rent").startswith("GpuFailed")
        assert does("release") == "done"
        runpod.faults.model_breaks = ""
        runpod.faults.secret = "another"
        assert does("rent").startswith("GpuFailed: The GPU refuses what Syntone asks")
        assert does("release") == "done"
        runpod.faults.secret = None

        assert does("rent") == "done"
        assert does("make", BATCH[0]) == "done"
        assert does("copy", BATCH[0].id, folder / "library.flac") == "done"
        wait_until(lambda: runpod.awake)
        shown = [seen_by_others(process) for process in with_all_it_started(helper_of(folder))]
        assert does("copy", "never-made", folder / "no.flac").startswith("GpuFailed")
        runpod.created[-1].process.kill()
        runpod.faults.unconfirmed_releases = 1
        assert does("release").startswith("NotReleased")
        assert does("release") == "done"
        wait_until(lambda: not runpod.awake)  # its file goes, and all files are read below
    finally:
        server.end()

    for program in ("syntone.gpu.runpod", "fake_ssh.py", "fake_caffeinate.py"):
        assert any(program in one and "PATH=" in one for one in shown), program
    log, errors = (folder / ".gpunit/log").read_text(), capfd.readouterr().err
    assert "Traceback" in log  # so what is looked through has the failures in it
    assert "Traceback" in errors
    home = everything_in(Path.home())  # what gpunit keeps there, and the disks of the pods
    assert "ledger.jsonl" in home
    places = (*shown, *said, errors, everything_in(folder), home)
    for place in (*places, *runpod.heard):
        assert KEY not in place
    secrets = {pod.secret for pod in runpod.created}
    assert len(secrets) == 3  # one for each rental
    for secret in secrets:
        assert [call.split(" {")[0] for call in runpod.heard if secret in call] == ["POST /v2/pods"]
        assert not [place for place in places if secret in place]
