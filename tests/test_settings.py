"""Where the library is, where the app listens, and whether it may rent: settings, with the
operator's usual values. They come from the environment, and from the file `.env`."""

import traceback
from pathlib import Path

import pytest

from syntone.settings import Settings, read_env_file

KEY = "rpa_THE0KEY0OF0THE0SETTINGS"


def test_with_nothing_set_it_is_the_music_folder_and_port_8787() -> None:
    settings = Settings.read({})

    assert settings == Settings(folder=Path.home() / "Music/syntone", port=8787)


def test_the_folder_and_the_port_can_be_set() -> None:
    settings = Settings.read({"SYNTONE_FOLDER": "~/elsewhere", "SYNTONE_PORT": "9000"})

    assert settings == Settings(folder=Path.home() / "elsewhere", port=9000, folder_named=True)


def test_an_empty_folder_is_none_that_was_named() -> None:
    assert Settings.read({"SYNTONE_FOLDER": ""}) == Settings.read({})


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


def test_renting_is_switched_on_by_a_1_and_by_nothing_else() -> None:
    assert Settings.read({"SYNTONE_RENT": "1"}).may_rent
    assert not Settings.read({"RUNPOD_API_KEY": KEY}).may_rent
    for off in ("", "0"):
        assert not Settings.read({"SYNTONE_RENT": off}).may_rent
    with pytest.raises(ValueError, match="^SYNTONE_RENT is 'yes'"):
        Settings.read({"SYNTONE_RENT": "yes"})


def test_the_key_is_there_and_does_not_show() -> None:
    settings = Settings.read({"RUNPOD_API_KEY": KEY})

    assert settings.runpod_key == KEY
    assert KEY not in f"{settings} {settings!r}"


@pytest.mark.parametrize("wrong", [f"{KEY} ", f"{KEY}\n", f"“{KEY}”", f"{KEY}\t#"])
def test_a_key_that_can_be_none_is_refused_and_does_not_show(wrong: str) -> None:
    with pytest.raises(ValueError, match="^RUNPOD_API_KEY ") as refused:
        Settings.read({"RUNPOD_API_KEY": wrong})
    assert KEY not in "".join(traceback.format_exception(refused.value))


def test_a_file_has_a_setting_on_each_line(tmp_path: Path) -> None:
    (tmp_path / ".env").write_text(
        "# what Syntone needs to rent\n"
        "\n"
        f"RUNPOD_API_KEY={KEY}\n"
        "export SYNTONE_RENT=1   # only for today\n"
        'SYNTONE_FOLDER="~/my music # 1"  # with a space\r\n'
        "  SYNTONE_PORT = '9000'\n"
        "AN_ADDRESS=http://127.0.0.1/#here?a=b\n"
        "NOTHING=\n"
        "NOTHING_EITHER=  # yet\n"
    )

    assert read_env_file(tmp_path / ".env") == {
        "RUNPOD_API_KEY": KEY,
        "SYNTONE_RENT": "1",
        "SYNTONE_FOLDER": "~/my music # 1",
        "SYNTONE_PORT": "9000",
        "AN_ADDRESS": "http://127.0.0.1/#here?a=b",
        "NOTHING": "",
        "NOTHING_EITHER": "",
    }


def test_a_file_that_is_not_there_sets_nothing(tmp_path: Path) -> None:
    assert read_env_file(tmp_path / ".env") == {}


@pytest.mark.parametrize("line", [KEY, f"RUNPOD_API_KEY: {KEY}", f'RUNPOD_API_KEY="{KEY}'])
def test_a_line_that_is_no_setting_is_named_and_does_not_show(tmp_path: Path, line: str) -> None:
    file = tmp_path / ".env"
    file.write_text(f"SYNTONE_RENT=1\n{line}\n")
    with pytest.raises(ValueError, match="line 2 is not NAME=value") as refused:
        read_env_file(file)
    said = "".join(traceback.format_exception(refused.value))
    assert str(file) in said
    assert KEY not in said


def test_a_file_that_cannot_be_read_is_named(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match=f"^{tmp_path} cannot be read"):
        read_env_file(tmp_path)
