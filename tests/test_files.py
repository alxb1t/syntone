"""A file is whole at its place, or not there."""

import errno
import fcntl
import os
import subprocess
import sys
from collections.abc import Callable
from pathlib import Path
from tempfile import TemporaryDirectory

import pytest

from syntone.files import hold, whole_file

FULL = 51  # what macOS calls F_FULLFSYNC: the drive itself is to write what it was given


def flushed_as_on_linux(monkeypatch: pytest.MonkeyPatch, done: Callable[[int], None]) -> None:
    fsync = os.fsync

    def flush(file: int) -> None:
        done(file)
        fsync(file)

    monkeypatch.delattr(fcntl, "F_FULLFSYNC", raising=False)
    monkeypatch.setattr(os, "fsync", flush)


def flushed_as_on_macos(monkeypatch: pytest.MonkeyPatch, done: Callable[[int], None]) -> None:
    def call(file: int, command: int) -> int:
        assert command == FULL
        done(file)
        return 0

    monkeypatch.setattr(fcntl, "F_FULLFSYNC", FULL, raising=False)
    monkeypatch.setattr(fcntl, "fcntl", call)


def flushed_as_on_a_share_on_macos(
    monkeypatch: pytest.MonkeyPatch, done: Callable[[int], None]
) -> None:
    """Its file system does not know that call."""

    def call(file: int, command: int) -> int:
        raise OSError(errno.ENOTSUP, os.strerror(errno.ENOTSUP))

    flushed_as_on_linux(monkeypatch, done)
    monkeypatch.setattr(fcntl, "F_FULLFSYNC", FULL, raising=False)
    monkeypatch.setattr(fcntl, "fcntl", call)


@pytest.mark.parametrize(
    "flushed", [flushed_as_on_linux, flushed_as_on_macos, flushed_as_on_a_share_on_macos]
)
def test_a_file_is_on_the_disk_before_it_is_at_its_place_and_its_name_after(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    flushed: Callable[[pytest.MonkeyPatch, Callable[[int], None]], None],
) -> None:
    """No test can cut the power. So it looks at the order in which the disk is asked."""
    done: list[tuple[str, int]] = []
    replace = os.replace

    def rename(part: Path, to: Path) -> None:
        done.append(("renamed", os.stat(part).st_ino))
        replace(part, to)

    flushed(monkeypatch, lambda file: done.append(("flushed", os.fstat(file).st_ino)))
    monkeypatch.setattr(os, "replace", rename)
    with whole_file(tmp_path / "track.flac") as part:
        part.write_text("music")

    file, folder = (tmp_path / "track.flac").stat().st_ino, tmp_path.stat().st_ino
    assert done == [("flushed", file), ("renamed", file), ("flushed", folder)]


def test_when_writing_fails_the_file_that_was_there_stays(tmp_path: Path) -> None:
    (tmp_path / "track.flac").write_text("an older one")

    with pytest.raises(OSError, match="full"), whole_file(tmp_path / "track.flac") as part:
        part.write_text("half of it")
        raise OSError("the disk is full")

    assert [file.read_text() for file in tmp_path.iterdir()] == ["an older one"]


def test_a_folder_is_held_by_one_until_it_ends_and_everybody_can_use_it(tmp_path: Path) -> None:
    holds = "import sys; from pathlib import Path; from syntone.files import hold\n"
    holds += "print(hold(Path(sys.argv[1])), flush=True); sys.stdin.read()"
    process = subprocess.Popen(
        [sys.executable, "-c", holds, str(tmp_path)],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    )
    with process:
        assert process.stdout and process.stdout.readline() == "True\n"

        assert not hold(tmp_path)
        (tmp_path / "track").write_text("made meanwhile")
        assert [entry.name for entry in tmp_path.iterdir()] == ["track"]

        process.kill()
    assert hold(tmp_path)


def test_half_a_file_is_kept_elsewhere_until_it_is_whole(tmp_path: Path) -> None:
    (tmp_path / "tracks").mkdir()
    with whole_file(tmp_path / "tracks/track.flac", tmp_path / "copying") as part:
        part.write_text("music")
        assert not list((tmp_path / "tracks").iterdir())

    assert (tmp_path / "tracks/track.flac").read_text() == "music"
    assert not (tmp_path / "copying").exists()


def test_a_file_can_be_on_another_disk_than_its_half(tmp_path: Path) -> None:
    other = Path("/dev/shm")
    if not other.exists() or other.stat().st_dev == tmp_path.stat().st_dev:
        pytest.skip("this machine has no second disk")
    with TemporaryDirectory(dir=other) as folder:
        with whole_file(Path(folder) / "track.flac", tmp_path / "copying") as part:
            part.write_text("music")
        assert (Path(folder) / "track.flac").read_text() == "music"
