"""The built web app: its files, and its one page at every address of its own; or, to a browser that
has not come by the link, the small page that says where the link is."""

from pathlib import Path, PurePosixPath

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles

from syntone.server.door import ASKED, Door

WITHOUT_KEY = Path(__file__).with_name("without_key.html").read_text()
NOT_KEPT = {"Cache-Control": "no-store"}


def add_pages(app: FastAPI, built: Path, door: Door) -> None:
    app.mount("/assets", StaticFiles(directory=built / "assets"))

    @app.get("/{address:path}")
    def page(address: str, request: Request) -> Response:
        """The web app itself knows its places. A file or an API address it does not know is 404."""
        parts = PurePosixPath(address).parts
        if parts and (parts[0] == "api" or "." in parts[-1]):
            raise HTTPException(404)
        if ASKED in request.query_params:
            # The whole address, for a path that begins with `//` alone is that of another site.
            without = str(request.url.remove_query_params(ASKED))
            onward = RedirectResponse(without, status_code=303, headers=NOT_KEPT)
            if door.fits(request.query_params[ASKED]):
                door.let_in(onward)
            return onward
        if not door.knows(request.cookies):
            if request.url.hostname == "localhost":
                # A cookie is that of one name, and the link is for this one.
                there = str(request.url.replace(hostname="127.0.0.1"))
                return RedirectResponse(there, status_code=303, headers=NOT_KEPT)
            return HTMLResponse(WITHOUT_KEY, status_code=403, headers=NOT_KEPT)
        # Its scripts have a new name in every build, so an old copy would ask for lost files.
        page = FileResponse(built / "index.html", headers={"Cache-Control": "no-cache"})
        door.let_in(page)  # for as long again
        return page
