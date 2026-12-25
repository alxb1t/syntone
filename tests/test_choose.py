"""Which GPU the app gets from its settings: the real one, which rents only when all is there."""

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

import pytest

from fake_runpod import FakeRunPod
from syntone.gpu import CannotRent
from syntone.gpu.choose import choose_gpu
from syntone.settings import Settings


@pytest.mark.parametrize(
    ("renting", "why"),
    [
        ({"RUNPOD_API_KEY": "a-key"}, "SYNTONE_RENT=1"),
        ({"SYNTONE_RENT": "1"}, "RUNPOD_API_KEY"),
        ({"SYNTONE_RENT": "1", "RUNPOD_API_KEY": "a-key"}, "not reached"),  # a test cannot
    ],
)
def test_it_rents_only_with_the_switch_and_the_key(
    runpod: FakeRunPod, folder: Path, renting: dict[str, str], why: str
) -> None:
    gpu = choose_gpu(Settings.read(renting | {"SYNTONE_FOLDER": str(folder)}))

    with pytest.raises(CannotRent, match=why):
        gpu.offers()
    with pytest.raises(CannotRent, match=why):
        gpu.rent(1, 1, lambda *_: None)
    gpu.release()


def test_the_app_asks_the_real_runpod_and_a_test_that_has_a_proxy_never_gets_there(
    runpod: FakeRunPod, folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    asked = set()

    class Refuses(BaseHTTPRequestHandler):
        def do_CONNECT(self) -> None:
            asked.add(self.path)
            self.send_error(403)

        def log_message(self, format: str, *args: object) -> None:
            pass

    with ThreadingHTTPServer(("127.0.0.1", 0), Refuses) as proxy:
        Thread(target=proxy.serve_forever, args=(0.01,)).start()
        for name in ("HTTPS_PROXY", "https_proxy"):
            monkeypatch.setenv(name, f"http://127.0.0.1:{proxy.server_port}")
        with pytest.raises(CannotRent, match="not reached"):
            choose_gpu(Settings(folder, 0, may_rent=True, runpod_key="a-key")).offers()
        proxy.shutdown()
    assert asked == {"api.runpod.io:443"}
