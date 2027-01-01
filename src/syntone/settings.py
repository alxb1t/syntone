"""What can be set from outside, by environment variables and the file `.env`."""

import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path

# A name, and its value, plain or in quotes. A plain one ends before ` #`, where a comment starts.
LINE = re.compile(
    r"""(?:export\s+)?(?P<name>[A-Za-z_]\w*)\s*=\s*
        (?:"(?P<double>[^"]*)"|'(?P<single>[^']*)'|(?P<plain>(?!["'#]).*?))(?:\s+\#.*)?""",
    re.VERBOSE,
)


@dataclass(frozen=True)
class Settings:
    folder: Path  # the music folder: SYNTONE_FOLDER, or in practice the one beside it
    port: int  # where the app is, on this machine: SYNTONE_PORT; 0 takes any free one
    folder_named: bool = False  # by SYNTONE_FOLDER; else it is Syntone's own
    practice: bool = False  # Make runs on a pretend GPU: SYNTONE_PRACTICE is 1
    practice_speed: int = 30  # seconds of practice in each real one: SYNTONE_PRACTICE_SPEED
    may_rent: bool = False  # real GPUs, for real money: SYNTONE_RENT is 1
    runpod_key: str = field(default="", repr=False)  # RUNPOD_API_KEY; no error or log may show it

    @classmethod
    def read(cls, environment: Mapping[str, str]) -> "Settings":
        named = environment.get("SYNTONE_FOLDER") or ""
        port = environment.get("SYNTONE_PORT") or "8787"
        if not port.isdecimal() or int(port) > 65535:
            raise ValueError(f"SYNTONE_PORT is {port!r}, not a port from 0 to 65535")
        practice = environment.get("SYNTONE_PRACTICE") or "0"
        if practice not in ("0", "1"):
            raise ValueError(f"SYNTONE_PRACTICE is {practice!r}, not 1 or 0")
        speed = environment.get("SYNTONE_PRACTICE_SPEED") or str(cls.practice_speed)
        if not speed.isdecimal() or not int(speed):
            raise ValueError(f"SYNTONE_PRACTICE_SPEED is {speed!r}, not a whole number from 1")
        place = Path(named or "~/Music/syntone").expanduser().absolute()
        if practice == "1":  # the real folder is not even opened
            place = place.with_name(f"{place.name}-practice")
        rent = environment.get("SYNTONE_RENT") or "0"
        if rent not in ("0", "1"):
            raise ValueError(f"SYNTONE_RENT is {rent!r}, not 1 or 0")
        key = environment.get("RUNPOD_API_KEY") or ""
        if not re.fullmatch(r"[!-~]*", key):  # an error about it further on would show it
            raise ValueError("RUNPOD_API_KEY has a space or a character in it that no key has")
        return cls(
            folder=place,
            port=int(port),
            folder_named=bool(named),
            practice=practice == "1",
            practice_speed=int(speed),
            may_rent=rent == "1",
            runpod_key=key,
        )


def read_env_file(file: Path) -> dict[str, str]:
    """The settings in `file`, a line `NAME=value` for each; none when it is not there."""
    try:
        lines = file.read_text(encoding="utf-8", errors="replace").splitlines()
    except FileNotFoundError:
        return {}
    except OSError as wrong:
        raise ValueError(f"{file} cannot be read: {wrong.strerror}") from wrong
    found = {}
    for number, line in enumerate(map(str.strip, lines), start=1):
        if not line or line.startswith("#"):
            continue
        setting = LINE.fullmatch(line)
        if not setting:  # the line is not shown, for the key may be in it
            raise ValueError(f"{file}: line {number} is not NAME=value")
        found[setting["name"]] = setting["double"] or setting["single"] or setting["plain"] or ""
    return found
