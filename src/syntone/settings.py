"""What can be set from outside, by environment variables."""

from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    folder: Path  # the music folder: SYNTONE_FOLDER, or in practice the one beside it
    port: int  # where the app is, on this machine: SYNTONE_PORT; 0 takes any free one
    practice: bool = False  # Make runs on a pretend GPU: SYNTONE_PRACTICE is 1
    practice_speed: int = 30  # seconds of practice in each real one: SYNTONE_PRACTICE_SPEED

    @classmethod
    def read(cls, environment: Mapping[str, str]) -> "Settings":
        folder = environment.get("SYNTONE_FOLDER") or "~/Music/syntone"
        port = environment.get("SYNTONE_PORT") or "8787"
        if not port.isdecimal() or int(port) > 65535:
            raise ValueError(f"SYNTONE_PORT is {port!r}, not a port from 0 to 65535")
        practice = environment.get("SYNTONE_PRACTICE") or "0"
        if practice not in ("0", "1"):
            raise ValueError(f"SYNTONE_PRACTICE is {practice!r}, not 1 or 0")
        speed = environment.get("SYNTONE_PRACTICE_SPEED") or str(cls.practice_speed)
        if not speed.isdecimal() or not int(speed):
            raise ValueError(f"SYNTONE_PRACTICE_SPEED is {speed!r}, not a whole number from 1")
        place = Path(folder).expanduser().absolute()
        if practice == "1":  # the real folder is not even opened
            place = place.with_name(f"{place.name}-practice")
        return cls(place, int(port), practice == "1", int(speed))
