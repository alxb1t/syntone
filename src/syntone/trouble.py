"""What is wrong with the library, in the words that the operator reads: at the start, and in the
answers of the server."""

import errno
import os
import sqlite3
from pathlib import Path

from syntone.database import DatabaseRefused, NoLibrary

NOT_THERE = (errno.ENOENT, errno.ENOTDIR, errno.EEXIST)  # the last is for a file in its place
NOT_ALLOWED = (errno.EACCES, errno.EPERM)
FULL = (errno.ENOSPC, errno.EDQUOT)

ALLOW = "Allow Syntone to read and write it and the folder around it."


def trouble(folder: Path, wrong: BaseException) -> str | None:
    """What is wrong with the library in this music folder, and what helps. None when it is not the
    library that is in trouble, but Syntone itself has a fault."""
    match wrong:
        case DatabaseRefused():
            return str(wrong)
        case NoLibrary():
            return _away(folder) or (
                f"{wrong}. Put back the one that was there before the next start of Syntone, "
                "which makes a new one."
            )
        case sqlite3.Error():
            said = _in_sqlite(folder, wrong)
            return said and (_away(folder) or said)
        case OSError() if wrong.filename and _is_about(folder, Path(str(wrong.filename))):
            return _in_the_system(folder, wrong)
    return None


def is_gone(path: Path) -> bool:
    try:
        path.stat()
    except OSError as wrong:
        return wrong.errno in NOT_THERE
    return False


def _away(folder: Path) -> str | None:
    """That the folder is not there, or a part of it is a link to what is not. None when that is not
    what is wrong."""
    if is_gone(folder):
        return f"The music folder {folder} is not there. Connect its disk, or put the folder back."
    if os.path.isfile(folder):
        return f"The music folder {folder} is a file, and no folder."
    audio = folder / "library"
    if os.path.isfile(audio):
        return f"{audio} is a file, and no folder."
    for part in (audio, folder / "syntone.db"):
        if os.path.islink(part) and is_gone(part):
            return (
                f"{part} is a link to {os.readlink(part)}, which is not there. "
                "Connect its disk, or put it back."
            )
    return None


def _in_sqlite(folder: Path, wrong: sqlite3.Error) -> str | None:
    file = folder / "syntone.db"
    # Its first byte is the kind. An error that is not SQLite's own has none.
    match getattr(wrong, "sqlite_errorcode", 0) & 0xFF:
        case sqlite3.SQLITE_CORRUPT | sqlite3.SQLITE_NOTADB:
            return f"{file} is damaged. Put back a copy of it from a backup."
        case sqlite3.SQLITE_CANTOPEN | sqlite3.SQLITE_PERM:
            return f"{file} cannot be opened. {ALLOW}"
        case sqlite3.SQLITE_READONLY:
            return f"{file} cannot be written. {ALLOW}"
        case sqlite3.SQLITE_BUSY | sqlite3.SQLITE_LOCKED | sqlite3.SQLITE_PROTOCOL:
            return f"Another program keeps {file} locked. Try again, or quit that program."
        case sqlite3.SQLITE_FULL:
            return _full(folder)
        case sqlite3.SQLITE_IOERR:
            return f"The disk of the music folder {folder} does not work as it should: {wrong}."
    return None


def _in_the_system(folder: Path, wrong: OSError) -> str:
    said = f"{wrong.filename} cannot be used: {wrong.strerror}."
    if wrong.errno in NOT_THERE:
        return _away(folder) or said
    if wrong.errno in NOT_ALLOWED:
        return f"{said} {ALLOW}"
    return _full(folder) if wrong.errno in FULL else said


def _full(folder: Path) -> str:
    return f"The disk of the music folder {folder} is full. Make room on it."


def _is_about(folder: Path, path: Path) -> bool:
    """Whether it is in the folder, or the folder in it."""
    return path.is_relative_to(folder) or folder.is_relative_to(path)
