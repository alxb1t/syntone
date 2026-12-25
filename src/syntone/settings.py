"""What can be set from outside, by environment variables."""

from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    folder: Path  # the music folder: SYNTONE_FOLDER
    port: int  # where the app is, on this machine: SYNTONE_PORT; 0 takes any free one

    @classmethod
    def read(cls, environment: Mapping[str, str]) -> "Settings":
        folder = environment.get("SYNTONE_FOLDER") or "~/Music/syntone"
        port = environment.get("SYNTONE_PORT") or "8787"
        if not port.isdecimal() or int(port) > 65535:
            raise ValueError(f"SYNTONE_PORT is {port!r}, not a port from 0 to 65535")
        return cls(folder=Path(folder).expanduser().absolute(), port=int(port))
