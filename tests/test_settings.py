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
