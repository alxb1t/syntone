"""The `syntone` command."""

import argparse
import os
import sys
from pathlib import Path

from syntone.clock import Clock
from syntone.database import DatabaseRefused
from syntone.files import hold
from syntone.gpu.choose import choose_gpu
from syntone.gpu.pretend import PretendGpu
from syntone.library import open_library
from syntone.runner import Runner
from syntone.server import create_app
from syntone.server.process import serve
from syntone.settings import Settings, read_env_file

BUILT = Path(__file__).parents[2] / "web/dist"


def main() -> None:
    parser = argparse.ArgumentParser(prog="syntone", description="One person's focus-music player")
    commands = parser.add_subparsers(required=True)
    starting = commands.add_parser("start", help="serve the app on this machine")
    starting.add_argument("--env-file", type=Path, help="more settings, a line NAME=value for each")
    starting.set_defaults(run=start)
    sampling = commands.add_parser("sample", help="make the sample library in a new folder")
    sampling.add_argument("folder", type=Path)
    sampling.set_defaults(run=sample)
    importing = commands.add_parser("import", help="move the prototype's tracks into the library")
    importing.add_argument("folder", type=Path, help="where its .flac and .json files are")
    importing.set_defaults(run=import_tracks)
    parser.set_defaults(env_file=None)
    arguments = parser.parse_args()
    try:
        filed = read_env_file(arguments.env_file) if arguments.env_file else {}
        settings = Settings.read(filed | os.environ)
    except ValueError as wrong:
        sys.exit(f"syntone: {wrong}")
    try:
        arguments.run(settings, arguments)
    except DatabaseRefused as refused:
        sys.exit(f"syntone: {refused}")


def start(settings: Settings, _: argparse.Namespace) -> None:
    if not (BUILT / "index.html").is_file():
        sys.exit("syntone: the web app is not built. `make start` builds it and starts the app.")
    settings.folder.mkdir(parents=True, exist_ok=True)
    try:
        held = hold(settings.folder)
    except OSError as wrong:
        sys.exit(
            f"syntone: the music folder {settings.folder} cannot be locked, which keeps a second "
            f"Syntone out: {wrong.strerror}. SYNTONE_FOLDER can be one on a disk of this computer."
        )
    if not held:  # the other one may have a GPU, which this one would release
        sys.exit(
            f"syntone: another Syntone runs with the music folder {settings.folder}. Quit it first."
        )
    open_library(settings.folder).close()
    clock = Clock(settings.practice_speed if settings.practice else 1)
    gpu = choose_gpu(settings, clock)
    runner = Runner(settings.folder, gpu, clock)
    app = create_app(BUILT, runner, practice=gpu if isinstance(gpu, PretendGpu) else None)
    serve(app, runner, settings.port)


def sample(_: Settings, arguments: argparse.Namespace) -> None:
    from syntone.sample import make_sample  # its audio packages take time to load

    try:
        make_sample(arguments.folder)
    except FileExistsError as exists:
        sys.exit(f"syntone: {exists}")


def import_tracks(settings: Settings, arguments: argparse.Namespace) -> None:
    from syntone.prototype import import_prototype  # its audio packages take time to load

    source: Path = arguments.folder
    if not source.is_dir():
        sys.exit(f"syntone: there is no folder {source}")
    with open_library(settings.folder) as library:
        said = False
        for line in import_prototype(source, library):
            print(line)
            said = True
    if not said:
        sys.exit(f"syntone: {source} holds no track of the prototype")


if __name__ == "__main__":
    main()
