"""The built web app: its files, and its one page at every address of its own."""

from pathlib import Path, PurePosixPath

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles


def add_pages(app: FastAPI, built: Path) -> None:
    app.mount("/assets", StaticFiles(directory=built / "assets"))

    @app.get("/{address:path}")
    def page(address: str) -> FileResponse:
        """The web app itself knows its places. A file or an API address it does not know is 404."""
        parts = PurePosixPath(address).parts
        if parts and (parts[0] == "api" or "." in parts[-1]):
            raise HTTPException(404)
        # Its scripts have a new name in every build, so an old copy would ask for lost files.
        return FileResponse(built / "index.html", headers={"Cache-Control": "no-cache"})
