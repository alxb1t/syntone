"""Where the library is and where the app listens: settings, with the operator's usual values."""

from pathlib import Path

import pytest

from syntone.settings import Settings


def test_with_nothing_set_it_is_the_music_folder_and_port_8787() -> None:
    settings = Settings.read({})

    assert settings == Settings(folder=Path.home() / "Music/syntone", port=8787)


def test_the_folder_and_the_port_can_be_set() -> None:
    settings = Settings.read({"SYNTONE_FOLDER": "~/elsewhere", "SYNTONE_PORT": "9000"})

    assert settings == Settings(folder=Path.home() / "elsewhere", port=9000)


@pytest.mark.parametrize("port", ["music", "-1", "65536"])
def test_a_port_that_is_none_is_refused_by_name(port: str) -> None:
    with pytest.raises(ValueError, match="SYNTONE_PORT"):
        Settings.read({"SYNTONE_PORT": port})


def test_practice_has_a_music_folder_of_its_own_beside_the_real_one() -> None:
    usual = Settings.read({"SYNTONE_PRACTICE": "1"})
    elsewhere = Settings.read({"SYNTONE_PRACTICE": "1", "SYNTONE_FOLDER": "/tmp/music"})

    assert (usual.practice, usual.folder) == (True, Path.home() / "Music/syntone-practice")
    assert (elsewhere.practice, elsewhere.folder) == (True, Path("/tmp/music-practice"))


@pytest.mark.parametrize("value", ["", "0"])
def test_practice_is_off_when_it_is_not_asked_for(value: str) -> None:
    assert Settings.read({"SYNTONE_PRACTICE": value}) == Settings.read({})


def test_the_speed_of_practice_can_be_set() -> None:
    assert Settings.read({}).practice_speed == 30
    assert Settings.read({"SYNTONE_PRACTICE_SPEED": "600"}).practice_speed == 600


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("SYNTONE_PRACTICE", "yes"),
        ("SYNTONE_PRACTICE_SPEED", "fast"),
        ("SYNTONE_PRACTICE_SPEED", "0"),
    ],
)
def test_a_practice_setting_that_is_none_is_refused_by_name(name: str, value: str) -> None:
    with pytest.raises(ValueError, match=f"^{name} is"):
        Settings.read({name: value})
