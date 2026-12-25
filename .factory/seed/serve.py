"""A local server for the app: the page, the library listing, the audio files, the ratings and the make job.

  GET  /                         web/index.html (and any other file under web/)
  GET  /api/tracks[?tag=t][&rating=like]
                                 the sidecars of the tracks that have audio, sorted by id (beats_s left out)
  GET  /api/config               the player's defaults: [modulation] plus crossfade_s and target_lufs from [serve]
  GET  /audio/<id>.flac          the track, with Range support (206 / 416)
  POST /api/tracks/<id>/rating   {"rating": "like" | "none" | "reject"} — like / none set or clear `rating` in the
                                 sidecar; reject moves the track's two files into <library>/rejected/
  GET  /api/presets              the presets of config.toml: name, tags, prompt, bpm, minutes
  POST /api/make                 {"preset": name} or {"prompt", "bpm", "minutes", "tags", "title"?}, plus "count" —
                                 starts the one make job (202); 409 with the running job while one runs
  GET  /api/make                 the job: idle | running | done | failed, its progress and its new ids

Only names inside the library and web/ are served; anything else is a 404. A POST must be JSON from the page's own
origin, so no other site open in the browser can rate a track or start a job.
"""

import importlib
import json
import math
import mimetypes
import os
import re
import sys
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime
from functools import partial
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

WEB = Path(__file__).resolve().parent.parent / "web"
TRACK_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")
RATING_ROUTE = re.compile(r"/api/tracks/([^/]+)/rating")
TAG = re.compile(r"^[a-z0-9][a-z0-9-]{0,31}$")
CHUNK = 1 << 16
TYPES = {".js": "text/javascript", ".html": "text/html; charset=utf-8", ".css": "text/css", ".flac": "audio/flac"}
RATINGS = ("like", "none", "reject")
REJECTED = "rejected"  # the folder inside the library that rejected tracks move to
MAX_BODY = 1 << 16
LOCAL_HOSTS = ("127.0.0.1", "localhost")
COUNT_MAX, PROMPT_MAX, TITLE_MAX, TAGS_MAX = 5, 1000, 120, 8
BPM_RANGE, MINUTES_RANGE = (40, 200), (0.5, 10)
PRESET_FIELDS = ("name", "tags", "prompt", "bpm", "minutes")
DEFAULT_MAKER = "fm.make:make"

_sidecars = threading.Lock()  # one sidecar rewrite of this server's at a time


def list_tracks(library: Path, tag: str | None = None, rating: str | None = None) -> list[dict]:
    tracks = []
    for sidecar in sorted(library.glob("*.json")):
        if not sidecar.with_suffix(".flac").exists():
            continue
        try:
            meta = json.loads(sidecar.read_text())
        except (OSError, json.JSONDecodeError):
            continue
        if not isinstance(meta, dict):
            continue
        if tag and tag not in meta.get("tags", []):
            continue
        if rating and (meta.get("rating") or "none") != rating:
            continue
        meta.pop("beats_s", None)
        meta.setdefault("id", sidecar.stem)
        tracks.append(meta)
    return tracks


def _write_sidecar(path: Path, meta: dict) -> None:
    """Atomically: the whole new sidecar under a temporary name, then renamed over the old one."""
    tmp = path.with_name(f".{path.name}.tmp")
    tmp.write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
    os.replace(tmp, path)


def rate(library: Path, track_id: str, rating: str) -> dict:
    """Set a track's rating. LookupError: no such track; FileExistsError: rejected/ already holds that name."""
    sidecar, flac = library / f"{track_id}.json", library / f"{track_id}.flac"
    with _sidecars:
        try:
            meta = json.loads(sidecar.read_text())
        except (OSError, json.JSONDecodeError):
            raise LookupError(track_id) from None
        if not isinstance(meta, dict) or not flac.is_file():
            raise LookupError(track_id)
        if rating != "reject":
            meta.pop("rating", None)
            if rating == "like":
                meta["rating"] = "like"
            _write_sidecar(sidecar, meta)
            return {"id": track_id, "rating": meta.get("rating")}
        # Moved, never deleted: the sidecar first (the track leaves the listing), then the audio.
        rejected = library / REJECTED
        rejected.mkdir(exist_ok=True)
        if (rejected / sidecar.name).exists() or (rejected / flac.name).exists():
            raise FileExistsError(track_id)
        sidecar.rename(rejected / sidecar.name)
        try:
            flac.rename(rejected / flac.name)
        except OSError:
            (rejected / sidecar.name).rename(sidecar)
            raise
        _write_sidecar(rejected / sidecar.name, {**meta, "rating": "reject"})
        return {"id": track_id, "rating": "reject"}


# ---- the make job ---------------------------------------------------------------------------------------------


def _configured_maker(cfg: dict, preset_name: str, count: int) -> list[Path]:
    """The generator config.toml names — [make] maker = "module:function", fm.make:make when it names none.

    Imported only when a job runs: the server starts and plays without it.
    """
    module, _, name = cfg.get("make", {}).get("maker", DEFAULT_MAKER).partition(":")
    try:
        make = getattr(importlib.import_module(module), name or "make")
    except (ImportError, AttributeError) as e:
        raise RuntimeError(f"the generator is not there: {e}") from None
    return make(cfg, preset_name, count)


def _number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def make_request(body, presets: list[dict]) -> tuple[dict, dict | None]:
    """Check a POST /api/make body → (the request as kept, the free form as a preset — None for a named preset).

    ValueError carries the message for the 400.
    """
    if not isinstance(body, dict):
        raise ValueError("the body must be a JSON object")
    unknown = sorted(set(body) - {"preset", "prompt", "bpm", "minutes", "tags", "title", "count"})
    if unknown:
        raise ValueError(f"unknown field: {', '.join(unknown)}")
    count = body.get("count", 1)
    if type(count) is not int or not 1 <= count <= COUNT_MAX:
        raise ValueError(f"count must be a whole number from 1 to {COUNT_MAX}")
    if "preset" in body:
        if set(body) - {"preset", "count"}:
            raise ValueError("give a preset, or a free form (prompt, bpm, minutes) — not both")
        name = body["preset"]
        if not isinstance(name, str) or name not in [p["name"] for p in presets]:
            raise ValueError(f"no preset {name!r}")
        return {"preset": name, "count": count}, None

    prompt = body.get("prompt")
    prompt = " ".join(prompt.split()) if isinstance(prompt, str) else ""
    if not prompt:
        raise ValueError("prompt must be a non-empty string")
    if len(prompt) > PROMPT_MAX:
        raise ValueError(f"prompt is longer than {PROMPT_MAX} characters")
    bpm = body.get("bpm")
    if not _number(bpm) or not BPM_RANGE[0] <= bpm <= BPM_RANGE[1] or bpm != int(bpm):
        raise ValueError(f"bpm must be a whole number from {BPM_RANGE[0]} to {BPM_RANGE[1]}")
    minutes = body.get("minutes")
    if not _number(minutes) or not MINUTES_RANGE[0] <= minutes <= MINUTES_RANGE[1]:
        raise ValueError(f"minutes must be a number from {MINUTES_RANGE[0]} to {MINUTES_RANGE[1]}")
    tags = body.get("tags", [])
    if (not isinstance(tags, list) or len(tags) > TAGS_MAX
            or not all(isinstance(t, str) and TAG.match(t) for t in tags)):
        raise ValueError(f"tags must be a list of up to {TAGS_MAX} lowercase tags (letters, digits, hyphens)")
    title = body.get("title")
    if title is not None and not isinstance(title, str):
        raise ValueError("title must be a string")
    title = " ".join(title.split()) if title else ""
    if len(title) > TITLE_MAX:
        raise ValueError(f"title is longer than {TITLE_MAX} characters")
    form = {"prompt": prompt, "bpm": int(bpm), "minutes": int(minutes) if minutes == int(minutes) else minutes,
            "tags": list(dict.fromkeys(tags))}
    request = {**form, "count": count}
    if title:
        request["title"] = title
    return request, {"name": f"custom-{datetime.now():%H%M%S}", **form}


@dataclass
class Job:
    request: dict
    preset: str  # the name the generator was given: a preset of config.toml, or the free form's custom-<hhmmss>
    count: int
    before: frozenset  # the ids in the library when the job started
    started_at: str
    started: float = field(default_factory=time.monotonic)
    elapsed: float = 0.0
    state: str = "running"
    ids: list = field(default_factory=list)
    error: str | None = None


class MakeJobs:
    """The one make job: a background thread around `maker(cfg, preset_name, count) -> list[Path]`.

    `cfg` is the whole config.toml (None: this server makes nothing). `maker` is the seam: any callable of that
    shape — a local model, a rented GPU, a fake in the tests; left out, it is the one [make] maker names. What a
    maker owes the job: each track as `<id>.flac` beside `<id>.json` in cfg["library"]["path"], the sidecar's
    `preset` the name it was given, and the audio paths returned. The job reads its progress from the library — a
    new track of that preset has landed, and is done once its sidecar has a `bpm`.

    A maker takes a preset name only, so a free form goes in as a copy of cfg with one more preset, custom-<hhmmss>.
    """

    def __init__(self, library: Path, cfg: dict | None = None, maker=None):
        self.library, self.cfg, self.maker = library, cfg, maker
        self.lock = threading.Lock()
        self.job: Job | None = None

    def presets(self) -> list[dict]:
        return [{k: p.get(k) for k in PRESET_FIELDS} for p in (self.cfg or {}).get("preset", [])]

    def start(self, body) -> tuple[HTTPStatus, dict]:
        if self.cfg is None:
            return HTTPStatus.SERVICE_UNAVAILABLE, {"error": "this server has no generator configured"}
        try:
            request, custom = make_request(body, self.presets())
        except ValueError as e:
            return HTTPStatus.BAD_REQUEST, {"error": str(e)}
        cfg = {**self.cfg, "library": {**self.cfg.get("library", {}), "path": self.library}}
        if custom:
            cfg["preset"] = [*self.cfg.get("preset", []), custom]
        with self.lock:
            if self.job and self.job.state == "running":
                return HTTPStatus.CONFLICT, {"error": "a make job is already running", "job": self._state(self.job)}
            job = self.job = Job(request, custom["name"] if custom else request["preset"], request["count"],
                                 frozenset(p.stem for p in self.library.glob("*.json")),
                                 datetime.now().astimezone().isoformat(timespec="seconds"))
        threading.Thread(target=self._run, args=(job, cfg), daemon=True, name="fm-make").start()
        return HTTPStatus.ACCEPTED, self._state(job)

    def state(self) -> dict:
        return self._state(self.job)

    def making(self, track_id: str) -> bool:
        """Is the running job still writing this track's sidecar? (Its measuring ends with a whole rewrite.)"""
        job = self.job
        return bool(job and job.state == "running"
                    and any(t["id"] == track_id and "bpm" not in t for t in self._landed(job)))

    def _landed(self, job: Job) -> list[dict]:
        return [t for t in list_tracks(self.library) if t["id"] not in job.before and t.get("preset") == job.preset]

    def _state(self, job: Job | None) -> dict:
        if job is None:
            return {"state": "idle"}
        state = job.state  # read first: the thread sets it last
        if state == "running":
            landed = self._landed(job)
            ids, done = [t["id"] for t in landed], sum("bpm" in t for t in landed)
            elapsed = time.monotonic() - job.started
        else:
            ids, done, elapsed = job.ids, len(job.ids), job.elapsed
        return {"state": state, "request": job.request, "preset": job.preset, "started_at": job.started_at,
                "elapsed_s": round(elapsed, 1), "count": job.count, "done": done, "ids": ids, "error": job.error}

    def _run(self, job: Job, cfg: dict) -> None:
        state = "done"
        try:
            made = (self.maker or _configured_maker)(cfg, job.preset, job.count)
            ids = [Path(p).stem for p in made] if made else [t["id"] for t in self._landed(job)]
            self._retitle(ids, job.request.get("title"))
        except (Exception, SystemExit) as e:  # the generator ends a failed run with SystemExit
            state, job.error = "failed", str(e) or type(e).__name__
            ids = [t["id"] for t in self._landed(job)]  # what landed before it failed stays in the library
        job.ids, job.elapsed = ids, time.monotonic() - job.started
        job.state = state

    def _retitle(self, ids: list[str], title: str | None) -> None:
        """The generator titles a track by its preset name; a free form's own title goes in afterwards."""
        for i, track_id in enumerate(ids if title else []):
            sidecar = self.library / f"{track_id}.json"
            with _sidecars:
                meta = json.loads(sidecar.read_text())
                meta["title"] = title if len(ids) == 1 else f"{title} {i + 1}"
                _write_sidecar(sidecar, meta)


def player_config(cfg: dict) -> dict:
    serve = cfg.get("serve", {})
    return {**cfg.get("modulation", {}),
            "crossfade_s": serve.get("crossfade_s", 8.0),
            "target_lufs": serve.get("target_lufs", -16.0)}


_REFUSED = object()  # Handler._body's "the refusal is already sent"


class Handler(BaseHTTPRequestHandler):
    server_version = "fm"

    def __init__(self, *args, library: Path, web: Path, config: dict, jobs: MakeJobs, **kwargs):
        self.library, self.web, self.config, self.jobs = library.resolve(), web.resolve(), config, jobs
        super().__init__(*args, **kwargs)

    def log_message(self, fmt, *args):  # quiet: one line per error only
        pass

    def do_HEAD(self):
        self._route(head=True)

    def do_GET(self):
        self._route(head=False)

    def _route(self, head: bool):
        url = urlsplit(self.path)
        path = unquote(url.path)
        if path == "/api/tracks":
            query = parse_qs(url.query)
            tag, rating = query.get("tag", [None])[0], query.get("rating", [None])[0]
            return self._json(list_tracks(self.library, tag or None, rating or None), head)
        if path == "/api/config":
            return self._json(self.config, head)
        if path == "/api/presets":
            return self._json(self.jobs.presets(), head)
        if path == "/api/make":
            return self._json(self.jobs.state(), head)
        if path.startswith("/audio/"):
            name = path.removeprefix("/audio/")
            if not name.endswith(".flac") or not TRACK_ID.match(name.removesuffix(".flac")):
                return self._error(HTTPStatus.NOT_FOUND)
            return self._file(self.library, name, head)
        return self._file(self.web, "index.html" if path == "/" else path.lstrip("/"), head)

    def do_POST(self):
        path = unquote(urlsplit(self.path).path)
        body = self._body()
        if body is _REFUSED:
            return
        rating = RATING_ROUTE.fullmatch(path)
        if rating:
            return self._rate(rating[1], body)
        if path == "/api/make":
            status, answer = self.jobs.start(body)
            return self._json(answer, status=status)
        return self._error(HTTPStatus.NOT_FOUND)

    def _rate(self, track_id: str, body):
        if not TRACK_ID.match(track_id) or not all(
                self._inside(self.library, f"{track_id}{suffix}") for suffix in (".json", ".flac")):
            return self._refuse(HTTPStatus.NOT_FOUND, "no such track")
        if not isinstance(body, dict) or set(body) != {"rating"} or body["rating"] not in RATINGS:
            return self._refuse(HTTPStatus.BAD_REQUEST, 'the body must be {"rating": "like" | "none" | "reject"}')
        if self.jobs.making(track_id):
            return self._refuse(HTTPStatus.CONFLICT, "this track is still being made")
        try:
            return self._json(rate(self.library, track_id, body["rating"]))
        except LookupError:
            return self._refuse(HTTPStatus.NOT_FOUND, "no such track")
        except FileExistsError:
            return self._refuse(HTTPStatus.CONFLICT, f"{REJECTED}/ already holds a track of that id")

    def _body(self):
        """The JSON body of a POST from the page's own origin — or _REFUSED, the refusal already sent.

        A page of another site can only send a form-typed POST without asking first, and it names its own Origin;
        both are refused here, and so is a Host that is not this machine (a rebound DNS name).
        """
        host = self.headers.get("Host", "")
        origin = self.headers.get("Origin")
        if host.rsplit(":", 1)[0] not in LOCAL_HOSTS or (origin is not None and origin != f"http://{host}"):
            return self._refuse(HTTPStatus.FORBIDDEN, "not from this page")
        try:
            length = int(self.headers.get("Content-Length", ""))
        except ValueError:
            return self._refuse(HTTPStatus.LENGTH_REQUIRED, "Content-Length is required")
        if length < 0 or length > MAX_BODY:
            if 0 < length <= 16 * MAX_BODY:
                self.rfile.read(length)  # take what is already on its way, so the refusal is read
            return self._refuse(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, f"the body is over {MAX_BODY} bytes")
        raw = self.rfile.read(length)
        if self.headers.get_content_type() != "application/json":
            return self._refuse(HTTPStatus.UNSUPPORTED_MEDIA_TYPE, "Content-Type must be application/json")
        try:
            return json.loads(raw)
        except (ValueError, RecursionError):
            return self._refuse(HTTPStatus.BAD_REQUEST, "the body is not JSON")

    def _refuse(self, status: HTTPStatus, message: str):
        self._json({"error": message}, status=status)
        return _REFUSED

    def _inside(self, root: Path, name: str) -> Path | None:
        if "\\" in name or "\0" in name:
            return None
        target = (root / name).resolve()
        return target if target.is_relative_to(root) and target.is_file() else None

    def _file(self, root: Path, name: str, head: bool):
        target = self._inside(root, name)
        if target is None:
            return self._error(HTTPStatus.NOT_FOUND)
        size = target.stat().st_size
        ctype = TYPES.get(target.suffix) or mimetypes.guess_type(target.name)[0] or "application/octet-stream"
        start, end, status = 0, size - 1, HTTPStatus.OK
        header = self.headers.get("Range")
        if header:
            span = _parse_range(header, size)
            if span is None:
                self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            start, end, status = *span, HTTPStatus.PARTIAL_CONTENT
        length = end - start + 1 if size else 0
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(length))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "no-cache")
        if status == HTTPStatus.PARTIAL_CONTENT:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.end_headers()
        if head or not length:
            return
        with target.open("rb") as f:
            f.seek(start)
            left = length
            while left:
                chunk = f.read(min(CHUNK, left))
                if not chunk:
                    break
                try:
                    self.wfile.write(chunk)
                except (BrokenPipeError, ConnectionResetError):
                    return  # the browser cancelled a range it no longer needs
                left -= len(chunk)

    def _json(self, value, head: bool = False, status: HTTPStatus = HTTPStatus.OK):
        body = json.dumps(value, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        if not head:
            self.wfile.write(body)

    def _error(self, status: HTTPStatus):
        body = f"{status.value} {status.phrase}\n".encode()
        self.send_response(status)
        self.send_header("Content-Type", "text/plain")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def _parse_range(header: str, size: int) -> tuple[int, int] | None:
    """One `bytes=a-b`, `bytes=a-` or `bytes=-n` range → (start, end) inclusive, or None when unsatisfiable."""
    m = re.fullmatch(r"\s*bytes=(\d*)-(\d*)\s*", header)
    if not m or (not m[1] and not m[2]):
        return None
    if m[1]:
        start = int(m[1])
        end = min(int(m[2]), size - 1) if m[2] else size - 1
    else:
        start, end = max(0, size - int(m[2])), size - 1
    return (start, end) if start <= end and start < size else None


def make_server(library: Path, config: dict, port: int, host: str = "127.0.0.1", web: Path = WEB, *,
                cfg: dict | None = None, maker=None):
    """`config` is what the page reads; `cfg` (the whole config.toml) and `maker` are the make job's — see MakeJobs."""
    library = Path(library).resolve()
    handler = partial(Handler, library=library, web=Path(web), config=config, jobs=MakeJobs(library, cfg, maker))
    return ThreadingHTTPServer((host, port), handler)


def serve(cfg: dict) -> int:
    library = cfg["library"]["path"]
    library.mkdir(parents=True, exist_ok=True)
    try:
        server = make_server(library, player_config(cfg), cfg["serve"]["port"], cfg=cfg)
    except OSError as e:
        print(f"fm serve: cannot listen on 127.0.0.1:{cfg['serve']['port']} ({e.strerror}) — "
              "another server holds it; change [serve] port in config.toml or pass --port", file=sys.stderr)
        return 1
    host, port = server.server_address[:2]
    print(f"fm serve: http://{host}:{port}/  ·  library {library} ({len(list_tracks(library))} tracks)  ·  Ctrl-C stops", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0
