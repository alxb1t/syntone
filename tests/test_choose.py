"""Which GPU the app gets from its settings: a pretend one in practice, and else the real one, which
rents only when all is there."""

from functools import partial
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

import pytest

from clocks import JumpingClock
from fake_runpod import KEY, FakeRunPod
from gpu_contract import ORDER, rent
from syntone.clock import Clock
from syntone.gpu import CannotRent, NotRented
from syntone.gpu.choose import choose_gpu
from syntone.gpu.pretend import PretendGpu
from syntone.gpu.runpod import RunPodGpu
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
    gpu = choose_gpu(Settings.read(renting | {"SYNTONE_FOLDER": str(folder)}), Clock())

    with pytest.raises(CannotRent, match=why):
        gpu.offers()
    with pytest.raises(CannotRent, match=why):
        gpu.rent(1, 1, lambda *_: None)
    gpu.release()


def test_in_practice_it_is_a_pretend_one_whatever_else_is_set(
    runpod: FakeRunPod, folder: Path
) -> None:
    renting = {"SYNTONE_RENT": "1", "RUNPOD_API_KEY": KEY, "SYNTONE_FOLDER": str(folder)}

    gpu = choose_gpu(Settings.read(renting | {"SYNTONE_PRACTICE": "1"}), Clock())

    assert isinstance(gpu, PretendGpu)
    assert [offer.gpu for offer in gpu.offers()] == ["Pretend GPU"]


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
            choose_gpu(Settings(folder, 0, may_rent=True, runpod_key="a-key"), Clock()).offers()
        proxy.shutdown()
    assert asked == {"api.runpod.io:443"}


def test_the_time_of_a_real_rental_passes_on_the_clock_of_the_session(
    runpod: FakeRunPod, folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """As the session's own alarm does. The time of day can be set in the middle of a rental, and
    the GPU would be taken for one that has stopped itself."""
    monkeypatch.setattr("syntone.gpu.choose.RunPodGpu", partial(RunPodGpu, api=runpod.url))
    clock = JumpingClock()
    gpu = choose_gpu(Settings(folder, 0, may_rent=True, runpod_key=KEY), clock)
    try:
        rental = rent(gpu)

        clock.time += rental.lasts

        with pytest.raises(NotRented, match="The GPU has stopped itself: the limit is spent"):
            gpu.make(ORDER)
    finally:
        gpu.release()
