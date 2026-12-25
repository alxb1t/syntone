"""The real GPU, against a RunPod that is only faked. gpunit between them is the real one."""

from collections.abc import Iterator
from pathlib import Path

import pytest

from fake_runpod import KEY, Card, FakeRunPod
from syntone.gpu import CannotRent, Offer
from syntone.gpu.runpod import RunPodGpu

A4500, A5000, ADA = "NVIDIA RTX A4500", "NVIDIA RTX A5000", "NVIDIA RTX 4000 Ada Generation"


@pytest.fixture
def runpod(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeRunPod]:
    for name in ("HTTPS_PROXY", "https_proxy"):  # nothing reaches the real one, by mistake either
        monkeypatch.setenv(name, "http://127.0.0.1:9")
    with FakeRunPod() as fake:
        yield fake


@pytest.fixture
def gpu(runpod: FakeRunPod, tmp_path: Path) -> RunPodGpu:
    return RunPodGpu(KEY, tmp_path / "music", api=runpod.url)


def test_the_offers_are_the_three_gpus_with_their_price_and_stock_now(
    runpod: FakeRunPod, gpu: RunPodGpu
) -> None:
    runpod.cards[A5000].in_stock = False
    assert gpu.offers() == [
        Offer(A4500, 0.25, True),
        Offer(A5000, 0.27, False),
        Offer(ADA, 0.28, True),
    ]

    runpod.cards[A4500] = Card(0.31, 20, in_stock=False)
    assert gpu.offers()[0] == Offer(A4500, 0.31, False)


def test_a_gpu_that_runpod_has_no_more_is_not_offered(runpod: FakeRunPod, gpu: RunPodGpu) -> None:
    del runpod.cards[A4500]
    assert [offer.gpu for offer in gpu.offers()] == [A5000, ADA]


def test_without_an_answer_with_prices_nothing_can_be_rented(
    runpod: FakeRunPod, tmp_path: Path
) -> None:
    with pytest.raises(CannotRent, match="does not accept the key") as refused:
        RunPodGpu("another-key", tmp_path, api=runpod.url).offers()
    assert "another-key" not in str(refused.value)

    with pytest.raises(CannotRent, match="RunPod is not reached"):
        RunPodGpu(KEY, tmp_path, api="http://127.0.0.1:9/v2").offers()
