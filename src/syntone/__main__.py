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
    sampling = commands.add_parser("sample", help="make the sample library in a new folder")
    sampling.add_argument("folder", type=Path)
    sampling.set_defaults(run=sample)
    arguments = parser.parse_args()
    try:
        settings = Settings.read(os.environ)
    except ValueError as wrong:
        sys.exit(f"syntone: {wrong}")
    try:
        arguments.run(settings, arguments)
    except DatabaseRefused as refused:
        sys.exit(f"syntone: {refused}")


def start(settings: Settings, _: argparse.Namespace) -> None:
    if not (BUILT / "index.html").is_file():
        sys.exit("syntone: the web app is not built. `make start` builds it and starts the app.")
    open_library(settings.folder).close()
    uvicorn.run(create_app(BUILT), host="127.0.0.1", port=settings.port, access_log=False)


def sample(_: Settings, arguments: argparse.Namespace) -> None:
    from syntone.sample import make_sample  # its audio packages take time to load

    try:
        make_sample(arguments.folder)
    except FileExistsError as exists:
        sys.exit(f"syntone: {exists}")


if __name__ == "__main__":
    main()
