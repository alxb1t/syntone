"""A file is whole at its place, or not there."""

import os
import subprocess
import sys
from pathlib import Path

import pytest

from syntone.files import hold, whole_file


def test_a_file_is_on_the_disk_before_it_is_at_its_place_and_its_name_after(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """No test can cut the power. So it looks at the order in which the disk is asked."""
    done: list[tuple[str, int]] = []
    fsync, replace = os.fsync, os.replace

    def flush(file: int) -> None:
        done.append(("flushed", os.fstat(file).st_ino))
        fsync(file)

    def rename(part: Path, to: Path) -> None:
        done.append(("renamed", os.stat(part).st_ino))
        replace(part, to)

    monkeypatch.setattr(os, "fsync", flush)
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
