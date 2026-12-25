"""A file is whole at its place, or not there."""

import os
from pathlib import Path
from tempfile import TemporaryDirectory

import pytest

from syntone.files import whole_file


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
