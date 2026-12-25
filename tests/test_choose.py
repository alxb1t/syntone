"""Which GPU the app gets: a pretend one in practice, and else one that says why there is none."""

from pathlib import Path

import pytest

from syntone.clock import Clock
from syntone.gpu import CannotRent, NotRented
from syntone.gpu.choose import choose_gpu
from syntone.settings import Settings


def test_in_practice_there_is_one_to_rent() -> None:
    gpu = choose_gpu(Settings.read({"SYNTONE_PRACTICE": "1"}), Clock())

    assert [offer.gpu for offer in gpu.offers()] == ["Pretend GPU"]


def test_outside_practice_nothing_can_be_rented_and_it_says_why(tmp_path: Path) -> None:
    gpu = choose_gpu(Settings.read({}), Clock())

    with pytest.raises(CannotRent, match="make practice"):
        gpu.offers()
    with pytest.raises(CannotRent, match="make practice"):
        gpu.rent(1, 1, lambda *_: None)
    with pytest.raises(NotRented):
        gpu.copy("20260301-090000-electronic", tmp_path / "track.flac")
    gpu.release()
