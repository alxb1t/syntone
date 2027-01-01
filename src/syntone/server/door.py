"""The door of the web app: who may write, and how a browser gets to.

Any program on this computer can ask the server for the page, so nothing that comes with the page
tells the operator's browser from another program. The key does: the terminal where Syntone was
started says it in a link, and the browser that opens the link has it as a cookie from then on.

So a program, or another user of this computer, that can only ask the server can write nothing; what
the API reads they can read. It does not keep out who can read the music folder: they could delete
its tracks without it. Nor who
listens on this computer, at a port that the browser opens at 127.0.0.1 or at Syntone's own while
that does not run: a browser sends its cookies to every port. The README says what to do in doubt.
"""

import re
import secrets
from collections.abc import Mapping
from contextlib import suppress
from hashlib import sha256
from pathlib import Path

from fastapi import FastAPI
from starlette.responses import Response

from syntone.files import whole_file

FILE = ".web-key"  # in the music folder
ASKED = "key"  # in the query of the link
# For so long a browser keeps the cookie, from each page on. Chrome keeps none longer.
DAYS = 400


class Door:
    def __init__(self, folder: Path) -> None:
        """`folder` is the music folder, which keeps the key from one start to the next."""
        self._key = _kept_key(folder / FILE)
        # Cookies know no ports: without this, that of practice would take the place of the other's.
        self._cookie = f"syntone-{sha256(self._key.encode()).hexdigest()[:8]}"

    def link(self, address: str) -> str:
        """To this app at this address, such as `http://127.0.0.1:8787`, with the key in it: for the
        terminal only."""
        return f"{address}/?{ASKED}={self._key}"

    def fits(self, key: str) -> bool:
        return secrets.compare_digest(key.encode(), self._key.encode())

    def knows(self, cookies: Mapping[str, str]) -> bool:
        return self.fits(cookies.get(self._cookie, ""))

    def let_in(self, answer: Response) -> None:
        """The browser that gets this answer is known from now on."""
        # `lax`: a link to the app on another site is to show the app. A write from there is refused
        # by its origin.
        answer.set_cookie(
            self._cookie, self._key, max_age=DAYS * 24 * 3600, httponly=True, samesite="lax"
        )


def link(app: FastAPI, address: str) -> str:
    """The link that lets a browser into this app, which is at this address."""
    return app.state.door.link(address)


def _kept_key(file: Path) -> str:
    """The key in the file. When there is none that is whole, a new one, which is put there."""
    with suppress(OSError):
        kept = file.read_bytes().decode(errors="replace").strip()
        if re.fullmatch(r"[\w-]{43}", kept, re.ASCII):
            with suppress(OSError):  # some disks have no such rights
                file.chmod(0o600)  # a copy of the folder may have lost them
            return kept
    key = secrets.token_urlsafe(32)
    # Without the file, as on a full disk, it counts until the next start: that start may be what
    # releases a GPU, and is not to fail for this.
    with suppress(OSError), whole_file(file) as part:
        part.unlink(missing_ok=True)
        part.touch(0o600, exist_ok=False)  # closed before the key is in it
        part.write_text(f"{key}\n")
    return key
