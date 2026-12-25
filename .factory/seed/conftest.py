import http.client
import json
import sys
import threading
import time
from pathlib import Path
from urllib.parse import urlsplit

import pytest

sys.path.insert(0, str(Path(__file__).parent))

from fixture import make_track  # noqa: E402
from fm.config import preset as find_preset  # noqa: E402
from fm.serve import make_server  # noqa: E402

PLAYER = {"target_hz": 16.0, "min_hz": 12.0, "max_hz": 20.0, "depth": 0.5, "sharpness": 0.0,
          "crossfade_s": 8.0, "target_lufs": -16.0}

PRESETS = [
    {"name": "electronic", "tags": ["focus", "electronic"], "prompt": "soft steady kick, warm pads", "bpm": 120,
     "minutes": 5},
    {"name": "classical", "tags": ["focus", "classical"], "prompt": "solo piano, soft strings", "bpm": 90,
     "minutes": 3, "note": "a key the page never sees"},
]


def make_cfg(library: Path) -> dict:
    """A whole config as fm.config.load() returns it, for a server that makes. The ACE-Step path leads nowhere."""
    return {"library": {"path": Path(library)}, "make": {"acestep": Path(library) / "no-acestep"},
            "preset": [dict(p) for p in PRESETS]}


@pytest.fixture(autouse=True)
def no_real_generator(monkeypatch):
    """No test reaches the real generator: importing fm.make fails here, as if the file were not there."""
    monkeypatch.setitem(sys.modules, "fm.make", None)


@pytest.fixture
def serve():
    """Start a server on a free port for a library; yields a function (library, cfg=, maker=) → base URL."""
    servers = []

    def start(library: Path, **make) -> str:
        server = make_server(library, PLAYER, 0, **make)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        servers.append(server)
        return f"http://127.0.0.1:{server.server_address[1]}"

    yield start
    for s in servers:
        s.shutdown()
        s.server_close()


class FakeMaker:
    """Stands in for fm.make.make(cfg, preset_name, count): a fixture track per count, never a model.

    Each track waits for `delay` seconds, or — with gated=True — for one step() from the test. `fail` is raised
    in place of the first track. Tracks come measured (a bpm in the sidecar) unless measured=False.
    """

    def __init__(self, delay: float = 0.0, gated: bool = False, fail: BaseException | None = None,
                 measured: bool = True):
        self.delay, self.fail, self.measured = delay, fail, measured
        self.gate = threading.Semaphore(0) if gated else None
        self.calls = []

    def step(self, n: int = 1):
        for _ in range(n):
            self.gate.release()

    def __call__(self, cfg: dict, preset_name: str, count: int = 1) -> list[Path]:
        self.calls.append((cfg, preset_name, count))
        p = find_preset(cfg, preset_name)
        made = []
        for i in range(count):
            if self.gate:
                assert self.gate.acquire(timeout=20), "the test never let the fake maker go on"
            time.sleep(self.delay)
            if self.fail:
                raise self.fail
            sidecar = {"title": f"{p['name']} take {i + 1}", "tags": list(p["tags"]), "preset": p["name"],
                       "prompt": p["prompt"], "bpm_asked": p["bpm"], "minutes_asked": p["minutes"]}
            if self.measured:
                sidecar |= {"bpm": float(p["bpm"]), "first_beat_s": 0.37, "lufs": -15.0}
            made.append(make_track(cfg["library"]["path"], f"made-{len(self.calls)}-{i + 1}-{p['name']}",
                                   bpm=p["bpm"], seconds=2, sidecar=sidecar))
        return made


NAMED_MAKER = FakeMaker()  # for a config that names its maker: "conftest:NAMED_MAKER"


def request(base: str, method: str, path: str, body=None, headers: dict | None = None):
    """A raw request, the path exactly as written → (status, the parsed JSON body or the raw bytes)."""
    u = urlsplit(base)
    conn = http.client.HTTPConnection(u.hostname, u.port, timeout=10)
    headers = dict(headers or {})
    if body is not None and not isinstance(body, bytes):
        body = json.dumps(body).encode()
        headers.setdefault("Content-Type", "application/json")
    conn.request(method, path, body=body, headers=headers)
    r = conn.getresponse()
    raw = r.read()
    conn.close()
    try:
        return r.status, json.loads(raw)
    except ValueError:
        return r.status, raw


def wait_for(base: str, state: str, seconds: float = 15.0) -> dict:
    """Poll GET /api/make until the job is in `state`."""
    deadline = time.monotonic() + seconds
    while True:
        job = request(base, "GET", "/api/make")[1]
        if job["state"] == state:
            return job
        assert time.monotonic() < deadline, f"the job never got to {state}: {job}"
        time.sleep(0.05)
