"""The `syntone` command."""

import argparse
import os
import sys
from collections.abc import Generator
from contextlib import contextmanager
from pathlib import Path

from syntone.clock import Clock
from syntone.database import NoLibrary
from syntone.files import hold
from syntone.gpu.choose import choose_gpu
from syntone.gpu.pretend import PretendGpu
from syntone.library import make_library, open_library
from syntone.runner import Runner
from syntone.server import create_app
from syntone.server.process import serve
from syntone.settings import Settings, read_env_file
from syntone.trouble import is_gone, trouble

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
    arguments.run(settings, arguments)


@contextmanager
def telling_trouble(folder: Path, named: bool = False) -> Generator[None]:
    """Trouble with the library in this music folder ends the command, in a sentence that says what
    is wrong. `named` is whether SYNTONE_FOLDER has named the folder."""
    try:
        yield
    except Exception as wrong:
        said = trouble(folder, wrong)
        if not said:
            raise
        if named and is_gone(folder):
            said += " It is where SYNTONE_FOLDER says. For a new library, make that folder first."
        sys.exit(f"syntone: {said}")


def start(settings: Settings, _: argparse.Namespace) -> None:
    if not (BUILT / "index.html").is_file():
        sys.exit("syntone: the web app is not built. `make start` builds it and starts the app.")
    folder = settings.folder
    with telling_trouble(folder, settings.folder_named):
        # Syntone makes its own folder, and the one for practice beside a place that is there. One
        # that is named and missing is a typing error, or its disk is away.
        if settings.practice or not settings.folder_named:
            folder.mkdir(parents=not settings.folder_named, exist_ok=True)
        try:
            held = hold(folder)
        except OSError as wrong:
            if wrong.filename:  # it cannot be opened at all
                raise
            sys.exit(
                f"syntone: the music folder {folder} cannot be locked, which keeps a second "
                f"Syntone out: {wrong.strerror}. SYNTONE_FOLDER can be one on a disk of this "
                "computer."
            )
        if not held:  # the other one may have a GPU, which this one would release
            sys.exit(
                f"syntone: another Syntone runs with the music folder {folder}. Quit it first."
            )
        audio = folder / "library"
        had_audio = audio.is_dir()
        with make_library(folder) as library:
            if library.is_new:
                print(f"Syntone has made a new library in the music folder {folder}", flush=True)
            elif not had_audio and library.tracks(beats=False):
                print(
                    f"{audio} was not there, so the audio of its tracks is missing. Syntone has "
                    "made it anew, empty. Put back the one that was there.",
                    flush=True,
                )
    clock = Clock(settings.practice_speed if settings.practice else 1)
    gpu = choose_gpu(settings, clock)
    runner = Runner(folder, gpu, clock)
    app = create_app(BUILT, runner, practice=gpu if isinstance(gpu, PretendGpu) else None)
    serve(app, runner, settings.port)


def sample(_: Settings, arguments: argparse.Namespace) -> None:
    from syntone.sample import make_sample  # its audio packages take time to load

    with telling_trouble(arguments.folder):
        try:
            make_sample(arguments.folder)
        except FileExistsError as exists:
            if exists.filename:  # it is no folder
                raise
            sys.exit(f"syntone: {exists}")


def import_tracks(settings: Settings, arguments: argparse.Namespace) -> None:
    from syntone.prototype import import_prototype  # its audio packages take time to load

    source: Path = arguments.folder
    if not source.is_dir():
        sys.exit(f"syntone: there is no folder {source}")
    folder, said = settings.folder, False
    with telling_trouble(folder, settings.folder_named):
        try:
            library = open_library(folder)
        except NoLibrary:
            if settings.folder_named and is_gone(folder):
                raise
            sys.exit(f"syntone: There is no library in {folder}. `make start` makes it.")
        with library:
            for line in import_prototype(source, library):
                print(line)
                said = True
    if not said:
        sys.exit(f"syntone: {source} holds no track of the prototype")


if __name__ == "__main__":
    main()
