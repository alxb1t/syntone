"""The `syntone` command."""

import argparse
import os
import sys
from pathlib import Path

import uvicorn

from syntone.database import DatabaseRefused
from syntone.library import open_library
from syntone.server import create_app
from syntone.settings import Settings

BUILT = Path(__file__).parents[2] / "web/dist"


def main() -> None:
    parser = argparse.ArgumentParser(prog="syntone", description="One person's focus-music player")
    commands = parser.add_subparsers(required=True)
    commands.add_parser("start", help="serve the app on this machine").set_defaults(run=start)
    arguments = parser.parse_args()
    try:
        settings = Settings.read(os.environ)
    except ValueError as wrong:
        sys.exit(f"syntone: {wrong}")
    try:
        arguments.run(settings)
    except DatabaseRefused as refused:
        sys.exit(f"syntone: {refused}")


def start(settings: Settings) -> None:
    if not (BUILT / "index.html").is_file():
        sys.exit("syntone: the web app is not built. `make start` builds it and starts the app.")
    open_library(settings.folder).close()
    uvicorn.run(create_app(BUILT), host="127.0.0.1", port=settings.port, access_log=False)


if __name__ == "__main__":
    main()
