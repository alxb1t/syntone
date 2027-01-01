"""The real GPU, against a RunPod that is only faked. gpunit between them is the real one."""

import json
import os
import signal
import socket
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import suppress
from dataclasses import replace
from pathlib import Path
from threading import Event

import pytest

from fake_runpod import KEY, NO_STOCK, Card, FakeRunPod
from gpu_contract import LIMIT, ORDER, GpuContract, NewGpu, rent
from other_process import helper_of, wait_until
from syntone.gpu import CannotRent, GpuFailed, NoStock, NotReleased, NotRented, Rental, Step
from syntone.gpu.runpod import IMAGE, RunPodGpu
from syntone.gpu.runpod.__main__ import _free_port
from syntone.gpu.runpod.prices import GPUS
from syntone.gpu.runpod.remote import Remote
from syntone.gpu.runpod.turn import may_be_rented

A4500, A5000, ADA = CHEAP = (
    "NVIDIA RTX A4500",
    "NVIDIA RTX A5000",
    "NVIDIA RTX 4000 Ada Generation",
)
L4, PRO, RTX = DEAR = ("NVIDIA L4", "NVIDIA RTX PRO 4500 Blackwell", "NVIDIA GeForce RTX 4090")


class Later:
    """In the place of `time` in the code of the real GPU, which counts its waits with it: the
    seconds that have passed, and those that a test lets pass in a moment."""

    def __init__(self) -> None:
        self.passed = 0.0

    def monotonic(self) -> float:
        return time.monotonic() + self.passed


@pytest.fixture
def later(monkeypatch: pytest.MonkeyPatch) -> Later:
    later = Later()
    monkeypatch.setattr("syntone.gpu.runpod.time", later)
    return later


def test_the_offers_are_the_gpus_cheap_ones_first_with_their_price_and_stock_now(
    runpod: FakeRunPod, gpu: RunPodGpu, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("syntone.gpu.runpod.prices.KEPT", 0)
    runpod.cards[A5000].in_stock = False
    assert [(offer.gpu, offer.price, offer.in_stock) for offer in gpu.offers()] == [
        (A4500, 0.25, True),
        (A5000, 0.27, False),
        (ADA, 0.28, True),
        (L4, 0.69, True),
        (PRO, 0.79, True),
        (RTX, 0.89, True),
    ]

    runpod.cards[A4500] = Card(0.31, 20, in_stock=False)
    first = gpu.offers()[0]
    assert (first.gpu, first.price, first.in_stock) == (A4500, 0.31, False)


def asked_for_prices(runpod: FakeRunPod) -> int:
    """How often: each time RunPod is asked for every GPU by itself."""
    calls = [call for call in runpod.heard if "/catalog/gpus/" in call]
    assert len(calls) % len(GPUS) == 0
    return len(calls) // len(GPUS)


@pytest.fixture
def kept_long(monkeypatch: pytest.MonkeyPatch) -> None:
    """The few seconds for which prices are kept are never over, however slow this machine is."""
    monkeypatch.setattr("syntone.gpu.runpod.prices.KEPT", 3600)


@pytest.mark.usefixtures("kept_long")
def test_the_prices_are_kept_for_a_few_seconds_and_then_asked_for_anew(
    runpod: FakeRunPod, gpu: RunPodGpu, monkeypatch: pytest.MonkeyPatch
) -> None:
    first = gpu.offers()
    runpod.cards[A4500].price = 0.31
    assert gpu.offers() == first
    assert asked_for_prices(runpod) == 1

    monkeypatch.setattr("syntone.gpu.runpod.prices.KEPT", 0)  # so they are over
    assert gpu.offers()[0].price == 0.31
    assert asked_for_prices(runpod) == 2


@pytest.mark.usefixtures("kept_long")
def test_reads_of_the_prices_at_the_same_time_ask_runpod_once(
    runpod: FakeRunPod, gpu: RunPodGpu
) -> None:
    with ThreadPoolExecutor(8) as threads:
        answers = [each.result() for each in [threads.submit(gpu.offers) for _ in range(20)]]

    assert all(answer == answers[0] for answer in answers)
    assert asked_for_prices(runpod) == 1


@pytest.mark.usefixtures("kept_long")
def test_that_there_are_no_prices_is_kept_as_well(runpod: FakeRunPod, gpu: RunPodGpu) -> None:
    runpod.faults.clock_behind = 3600
    for _ in range(3):
        with pytest.raises(CannotRent, match="60 minutes ahead"):
            gpu.offers()

    assert asked_for_prices(runpod) == 1


@pytest.mark.usefixtures("kept_long")
def test_what_rents_goes_by_the_prices_of_now_and_not_by_those_that_are_kept(
    runpod: FakeRunPod, gpu: RunPodGpu
) -> None:
    gpu.offers()
    runpod.cards[A4500].price = 0.31

    assert gpu.rent(0.30, LIMIT, lambda *_: None).gpu == A5000


def test_a_gpu_that_runpod_has_no_more_is_not_offered(runpod: FakeRunPod, gpu: RunPodGpu) -> None:
    del runpod.cards[A4500]
    assert [offer.gpu for offer in gpu.offers()] == [A5000, ADA, *DEAR]


def test_without_an_answer_with_prices_nothing_can_be_rented(
    runpod: FakeRunPod, tmp_path: Path
) -> None:
    with pytest.raises(CannotRent, match="does not accept the key") as refused:
        RunPodGpu("another-key", tmp_path, may_rent=True, api=runpod.url).offers()
    assert "another-key" not in str(refused.value)

    with pytest.raises(CannotRent, match="RunPod is not reached"):
        RunPodGpu(KEY, tmp_path, may_rent=True, api="http://127.0.0.1:9/v2").offers()


def test_while_renting_is_switched_off_nothing_is_asked_for_and_it_says_how_to_switch_it_on(
    runpod: FakeRunPod, folder: Path
) -> None:
    for key in (KEY, ""):
        gpu = RunPodGpu(key, folder, api=runpod.url)
        with pytest.raises(CannotRent, match="SYNTONE_RENT=1 to .env .* `make practice`"):
            gpu.offers()
        with pytest.raises(CannotRent, match="SYNTONE_RENT=1"):
            gpu.rent(1, LIMIT, lambda *_: None)
        gpu.release()
    assert not runpod.heard


def test_without_a_key_nothing_is_asked_for_and_it_says_where_the_key_goes(
    runpod: FakeRunPod, folder: Path
) -> None:
    gpu = RunPodGpu("", folder, may_rent=True, api=runpod.url)
    with pytest.raises(CannotRent, match="RUNPOD_API_KEY=… to .env"):
        gpu.offers()
    with pytest.raises(CannotRent, match="RUNPOD_API_KEY"):
        gpu.rent(1, LIMIT, lambda *_: None)
    gpu.release()
    assert not runpod.heard


def test_what_is_rented_is_released_also_once_renting_is_switched_off(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path
) -> None:
    runpod.leave_behind(folder, IMAGE)
    RunPodGpu(KEY, folder, api=runpod.url).release()
    assert not runpod.pods


def test_a_release_that_needs_the_key_says_so_when_there_is_none(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path
) -> None:
    runpod.leave_behind(folder, IMAGE)
    with pytest.raises(NotReleased, match="may still cost money.* RUNPOD_API_KEY=… to .env"):
        RunPodGpu("", folder, api=runpod.url).release()
    assert not runpod.heard

    gpu.release()
    assert not runpod.pods


def test_a_gpu_of_which_the_music_folder_has_nothing_is_released_when_the_caller_knows_of_one(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, tmp_path: Path
) -> None:
    """The computer was switched off right after the GPU was asked for: gpunit's files were not on
    the disk yet."""
    runpod.leave_behind(tmp_path, IMAGE)
    next_start = RunPodGpu(KEY, folder, api=runpod.url)
    next_start.release()  # nothing says that one may be rented, and nobody is asked
    assert runpod.pods
    assert not runpod.heard

    next_start.release(lost=True)

    assert not runpod.pods
    assert not may_be_rented(folder)
    rent(gpu)


def test_a_gpu_that_may_be_lost_is_released_only_once_runpod_has_listed_what_is_rented(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, tmp_path: Path
) -> None:
    runpod.leave_behind(tmp_path, IMAGE)
    with pytest.raises(NotReleased, match="may still cost money.* RUNPOD_API_KEY=… to .env"):
        RunPodGpu("", folder, api=runpod.url).release(lost=True)
    assert not runpod.heard

    next_start = RunPodGpu(KEY, folder, api=runpod.url)
    runpod.faults.unread_lists = 1
    with pytest.raises(NotReleased, match="The GPU is not released: RunPod answered 500."):
        next_start.release(lost=True)
    assert runpod.pods
    runpod.faults.unconfirmed_releases = 1
    with pytest.raises(NotReleased, match="The GPU is not released: RunPod answered 500."):
        next_start.release(lost=True)
    assert may_be_rented(folder)  # now the folder knows of it

    next_start.release()

    assert not runpod.pods


class TestRunPodGpu(GpuContract):
    @pytest.fixture
    def new_gpu(self, runpod: FakeRunPod, gpu: RunPodGpu, folder: Path) -> NewGpu:
        def new_gpu(
            *, in_stock: bool = True, unconfirmed_releases: int = 0, rented_before: bool = False
        ) -> RunPodGpu:
            if rented_before:
                runpod.leave_behind(folder, IMAGE)
            if not in_stock:
                runpod.sell_out()
            runpod.faults.unconfirmed_releases = unconfirmed_releases
            return gpu

        return new_gpu


def test_the_first_free_gpu_up_to_the_highest_price_is_rented_and_no_other(
    runpod: FakeRunPod, gpu: RunPodGpu
) -> None:
    runpod.cards[A4500].in_stock = False
    rental = gpu.rent(0.27, LIMIT, lambda *_: None)
    assert (rental.gpu, rental.price) == (A5000, 0.27)
    gpu.release()

    runpod.cards[A5000].in_stock = False  # the third is free, and too dear
    with pytest.raises(NoStock, match=r"No GPU up to \$0.27 an hour is free"):
        gpu.rent(0.27, LIMIT, lambda *_: None)
    assert len(runpod.created) == 1
    assert not runpod.pods


def refused_as_no_stock(gpu: RunPodGpu) -> str | None:
    """What a try that finds no GPU says beside that."""
    with pytest.raises(NoStock, match=r"No GPU up to \$0.28 an hour is free") as none:
        gpu.rent(0.28, LIMIT, lambda *_: None)
    return none.value.said


@pytest.mark.parametrize("free", [True, False], ids=["free", "taken"])
@pytest.mark.parametrize(
    "words",
    [
        "Your available balance is too low to rent this pod",
        "You have reached the maximum number of running instances",
        "Insufficient funds for this instance",
        "The spending limit of this account is reached",
        "The image is not yours",
    ],
)
def test_a_request_that_runpod_refuses_for_a_reason_that_stays_is_told_in_its_words(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, words: str, free: bool
) -> None:
    if not free:
        runpod.sell_out()
    runpod.faults.refuses = words

    with pytest.raises(CannotRent) as refused:
        gpu.rent(0.28, LIMIT, lambda *_: None)

    which = f"{A4500}, which its prices call free" if free else A4500
    assert str(refused.value) == (
        f"No GPU can be rented: RunPod refused the request for the {which}: Bad Request: {words}."
    )
    asked = [call.split('"id": "')[1].split('"')[0] for call in runpod.heard if "POST" in call]
    assert asked == [A4500, A5000, ADA]  # each once, and none is rented
    assert not runpod.created
    assert not may_be_rented(folder)

    runpod.faults.refuses = ""
    if free:
        assert gpu.rent(0.28, LIMIT, lambda *_: None).gpu == A4500


@pytest.mark.parametrize("free", [True, False], ids=["free", "taken"])
@pytest.mark.parametrize(
    "words",
    [
        "No instances are currently available at or below your maximum price",
        "There are no instances available that support the CUDA version of this image",
        "Capacity limit reached for this GPU",
        "Add credits to rent more capacity",
    ],
)
def test_a_refusal_that_speaks_of_stock_and_of_a_reason_that_stays_is_told_while_it_waits(
    runpod: FakeRunPod, gpu: RunPodGpu, words: str, free: bool
) -> None:
    """Either can be meant. A wait costs nothing, and who sees the words can give up."""
    if not free:
        runpod.sell_out()
    runpod.faults.refuses = words
    which = f"{A4500}, which its prices call free" if free else A4500

    assert refused_as_no_stock(gpu) == (
        f"RunPod refused the request for the {which}: Bad Request: {words}."
    )


def test_a_refusal_in_words_that_are_not_known_is_told_while_the_prices_call_the_gpu_free(
    runpod: FakeRunPod, gpu: RunPodGpu
) -> None:
    """Nobody can tell whether it is about stock. So it is asked for again, as for stock, and what
    RunPod says is not hidden. What it says has no key in it."""
    runpod.cards[A4500].in_stock = False
    runpod.faults.refuses = f"Come back later.\nYour key is {KEY}"
    words = (
        f"RunPod refused the request for the {A5000}, which its prices call free: Bad Request: "
        "Come back later. Your key is …."
    )
    assert refused_as_no_stock(gpu) == words

    runpod.faults.refuses = ""
    runpod.sell_out()
    assert refused_as_no_stock(gpu) is None

    runpod.faults.refuses = "Come back later"  # of GPUs that the prices call taken, too
    assert refused_as_no_stock(gpu) is None


@pytest.mark.parametrize(
    "words",
    [
        NO_STOCK,
        "There are no longer any instances available with the requested specifications",
        "This machine does not have the resources to deploy your pod. Please try a different "
        "machine",
        "No capacity in the secure cloud",
        "This GPU is out of stock",
    ],
)
def test_a_refusal_for_stock_is_told_when_it_comes_again_while_the_prices_call_the_gpu_free(
    runpod: FakeRunPod, gpu: RunPodGpu, words: str
) -> None:
    """Another one can have taken the GPU since the prices were read: once or twice."""
    runpod.faults.refuses = words
    said = (
        f"RunPod refused the request for the {A4500}, which its prices call free: Bad Request: "
        f"{words}."
    )
    assert [refused_as_no_stock(gpu) for _ in range(4)] == [None, None, said, said]

    runpod.sell_out()  # now the prices say so, too
    assert refused_as_no_stock(gpu) is None
    for card in runpod.cards.values():
        card.in_stock = True
    assert [refused_as_no_stock(gpu) for _ in range(2)] == [None, None]
    gpu.release()  # the next wait begins anew
    assert refused_as_no_stock(gpu) is None


def test_the_gpu_runs_the_pinned_image_where_the_driver_is_new_enough_for_it(
    runpod: FakeRunPod, gpu: RunPodGpu
) -> None:
    rent(gpu)

    asked = runpod.created[0].asked
    assert asked["image"] == IMAGE
    assert asked["gpu"]["minCudaVersion"] == "12.8"


def test_each_rental_has_a_secret_of_its_own_and_the_gpu_answers_only_who_has_it(
    runpod: FakeRunPod, gpu: RunPodGpu, tmp_path: Path
) -> None:
    for id in ("first", "second"):
        rent(gpu)
        pod = runpod.created[-1]
        with pytest.raises(GpuFailed, match="refuses what Syntone asks"):
            Remote(pod.port, "a guess").model()
        assert Remote(pod.port, pod.secret).model() == {"state": "ready"}
        gpu.make(replace(ORDER, id=id))
        gpu.copy(id, tmp_path / id)
        gpu.release()

    first, second = (pod.secret for pod in runpod.created)
    assert first != second
    assert min(len(first), len(second)) >= 43  # 32 bytes of chance


def test_a_gpu_with_the_image_from_before_the_secret_makes_tracks_still(
    runpod: FakeRunPod, gpu: RunPodGpu, tmp_path: Path
) -> None:
    runpod.faults.asks_for_no_secret = True
    rent(gpu)
    assert Remote(runpod.created[0].port, "a guess").model() == {"state": "ready"}

    gpu.make(ORDER)
    gpu.copy(ORDER.id, tmp_path / "track.flac")
    gpu.release()

    assert (tmp_path / "track.flac").exists()


def test_a_gpu_that_has_another_secret_is_given_up_at_once_and_can_be_released(
    runpod: FakeRunPod, gpu: RunPodGpu
) -> None:
    runpod.faults.secret = "another"
    started = time.monotonic()
    with pytest.raises(GpuFailed) as refused:
        rent(gpu)

    assert str(refused.value) == (
        "The GPU refuses what Syntone asks of it: the secret of this rental is not the one that "
        "it has."
    )
    assert time.monotonic() < started + 30  # and not after the quarter of an hour that a start has
    gpu.release()
    assert len(runpod.created) == 1
    assert not runpod.pods


def test_a_gpu_that_got_no_secret_ends_by_itself_and_is_given_back(
    runpod: FakeRunPod, gpu: RunPodGpu, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("syntone.gpu.runpod.LOOKING", 0.2)
    runpod.faults.secret = ""
    with pytest.raises(GpuFailed, match="the program on it has ended: SYNTONE_SECRET is not set"):
        rent(gpu)
    assert not runpod.pods  # before anybody has asked for the release


def test_a_gpu_that_refuses_the_secret_in_the_middle_makes_no_track_and_gives_none(
    runpod: FakeRunPod, gpu: RunPodGpu, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    rent(gpu)
    gpu.make(ORDER)
    monkeypatch.setattr("syntone.gpu.runpod.remote.HEADER", "Another-Header")

    with pytest.raises(GpuFailed, match="refuses what Syntone asks"):
        gpu.make(replace(ORDER, id="next"))
    with pytest.raises(GpuFailed, match="refuses what Syntone asks"):
        gpu.copy(ORDER.id, tmp_path / "track.flac")

    assert not list(tmp_path.iterdir())
    gpu.release()
    assert not runpod.pods


def test_what_runpod_says_shows_no_secret_also_when_it_says_it_back(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path
) -> None:
    asked: list[str] = []

    def says_it_back() -> None:
        _, _, body = runpod.heard[-1].split(" ", 2)
        asked.append(json.loads(body)["env"]["SYNTONE_SECRET"])
        runpod.faults.refuses = f"Invalid env: SYNTONE_SECRET={asked[-1]}, key {KEY}"

    runpod.at_a_create = says_it_back
    with pytest.raises(CannotRent, match="Invalid env: SYNTONE_SECRET=…, key …"):
        rent(gpu)

    log = (folder / ".gpunit/log").read_text()
    assert "Invalid env: SYNTONE_SECRET=…, key …" in log
    assert not [one for one in (*asked, KEY) if one in log]


def test_the_log_of_the_gpu_shows_no_secret_also_when_a_program_there_prints_it(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("syntone.gpu.runpod.LOOKING", 0.2)
    runpod.faults.program_ends = "no model, with SYNTONE_SECRET=$SYNTONE_SECRET set"
    with pytest.raises(GpuFailed, match="ended: no model, with SYNTONE_SECRET=… set"):
        rent(gpu)

    (pod,) = runpod.created
    assert pod.secret in pod.log()
    log = (folder / ".gpunit/log").read_text()
    assert "on the GPU: no model, with SYNTONE_SECRET=… set" in log
    assert pod.secret not in log


def test_a_track_that_was_damaged_on_its_way_is_not_kept(
    runpod: FakeRunPod, gpu: RunPodGpu, tmp_path: Path
) -> None:
    rent(gpu)
    gpu.make(ORDER)
    on_the_gpu = runpod.created[0].folder / "1.flac"
    whole = on_the_gpu.read_bytes()
    on_the_gpu.write_bytes(whole[:-1] + bytes([whole[-1] ^ 1]))

    with pytest.raises(GpuFailed, match="damaged"):
        gpu.copy(ORDER.id, tmp_path / "track.flac")
    assert not list(tmp_path.iterdir())

    on_the_gpu.write_bytes(whole)
    gpu.copy(ORDER.id, tmp_path / "track.flac")
    assert (tmp_path / "track.flac").read_bytes() == whole


def test_a_copy_on_a_connection_that_breaks_says_so_and_can_be_tried_again(
    runpod: FakeRunPod, gpu: RunPodGpu, tmp_path: Path
) -> None:
    rent(gpu)
    gpu.make(ORDER)
    with (
        runpod.breaking_tunnel(),
        pytest.raises(GpuFailed, match=r"The connection broke while the track .* was copied"),
    ):
        gpu.copy(ORDER.id, tmp_path / "track.flac")
    assert not list(tmp_path.iterdir())

    def copied() -> bool:  # gpunit opens the tunnel again
        with suppress(GpuFailed):
            gpu.copy(ORDER.id, tmp_path / "track.flac")
        return (tmp_path / "track.flac").exists()

    wait_until(copied)


def test_a_release_ends_the_copy_that_is_running(
    runpod: FakeRunPod, gpu: RunPodGpu, tmp_path: Path
) -> None:
    rent(gpu)
    gpu.make(ORDER)
    runpod.stall_the_tunnel()
    with ThreadPoolExecutor() as threads:
        copying = threads.submit(gpu.copy, ORDER.id, tmp_path / "track.flac")
        wait_until(lambda: runpod.stalled)
        gpu.release()
        assert isinstance(copying.exception(10), NotRented)
    assert not list(tmp_path.iterdir())


def test_a_release_of_another_process_leaves_the_copy_that_is_running_alone(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, tmp_path: Path
) -> None:
    rent(gpu)
    gpu.make(ORDER)
    ours = helper_of(folder)
    runpod.stall_the_tunnel()
    with ThreadPoolExecutor() as threads:
        copying = threads.submit(gpu.copy, ORDER.id, tmp_path / "track.flac")
        wait_until(lambda: runpod.stalled)
        another = RunPodGpu(KEY, folder, may_rent=True, api=runpod.url)
        releasing = threads.submit(another.release)
        wait_until(lambda: helper_of(folder) != ours)  # it waits for its turn
        os.kill(helper_of(folder), signal.SIGKILL)
        assert isinstance(releasing.exception(10), NotReleased)
        runpod.let_the_tunnel_go_on()
        assert copying.exception(30) is None
    assert (tmp_path / "track.flac").exists()


def test_a_track_that_the_model_cannot_make_says_why(gpu: RunPodGpu) -> None:
    rent(gpu)
    with pytest.raises(GpuFailed, match="ran out of memory"):
        gpu.make(replace(ORDER, prompt="cannot be made"))


def test_a_model_that_does_not_load_says_why_and_the_log_of_the_gpu_is_kept(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path
) -> None:
    runpod.faults.model_breaks = "there is no GPU here."  # some programs say it with a full stop
    with pytest.raises(GpuFailed, match=r"^The model failed: there is no GPU here\.$"):
        rent(gpu)
    gpu.release()
    assert not runpod.pods

    kept = (folder / ".gpunit/log").read_text()
    assert "on the GPU: Traceback" in kept
    assert "on the GPU: RuntimeError: there is no GPU here" in kept


def test_a_program_that_ends_on_the_gpu_is_noticed_and_its_log_is_kept(
    runpod: FakeRunPod, gpu: RunPodGpu, folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("syntone.gpu.runpod.LOOKING", 0.2)
    runpod.faults.program_ends = "PyTorch finds no GPU"
    with pytest.raises(GpuFailed, match="the program on it has ended: PyTorch finds no GPU"):
        rent(gpu)
    assert not runpod.pods  # given back at once, for it is of no use
    assert "on the GPU: PyTorch finds no GPU" in (folder / ".gpunit/log").read_text()
    gpu.release()


def test_a_gpu_that_has_not_answered_yet_gets_longer_than_one_that_stops_answering(
    runpod: FakeRunPod, gpu: RunPodGpu, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("syntone.gpu.runpod.SILENCE", 0.5)
    runpod.faults.program_late = 2
    rent(gpu)

    runpod.created[0].process.kill()
    with pytest.raises(GpuFailed, match="does not answer any more"):
        gpu.make(ORDER)


def test_a_gpu_whose_model_still_loads_after_15_minutes_is_given_up(
    runpod: FakeRunPod, gpu: RunPodGpu, later: Later
) -> None:
    runpod.faults.never_loads = True

    def a_quarter_of_an_hour(step: Step, rental: Rental) -> None:
        if step == Step.LOADING:
            later.passed += 15 * 60

    with ThreadPoolExecutor() as threads:
        renting = threads.submit(gpu.rent, 0.30, LIMIT, a_quarter_of_an_hour)
        try:
            failed = renting.exception(30)
            assert Remote(runpod.created[0].port, runpod.created[0].secret).model() == {
                "state": "loading"
            }
        finally:
            gpu.release()  # which ends a `rent` that waits on

    assert isinstance(failed, GpuFailed)
    assert str(failed) == "The GPU was not ready within 15 minutes."
    assert not runpod.pods


def test_a_track_that_is_still_being_made_after_10_minutes_is_given_up(
    runpod: FakeRunPod, gpu: RunPodGpu, later: Later
) -> None:
    rent(gpu)
    with ThreadPoolExecutor() as threads:
        making = threads.submit(gpu.make, replace(ORDER, prompt="takes a minute"))
        wait_until(lambda: runpod.busy)
        later.passed += 10 * 60
        failed = making.exception(30)

    assert isinstance(failed, GpuFailed)
    assert str(failed) == "The track was not made within 10 minutes."


def test_a_track_that_is_still_on_its_way_after_5_minutes_is_given_up_and_not_kept(
    runpod: FakeRunPod, gpu: RunPodGpu, later: Later, tmp_path: Path
) -> None:
    rent(gpu)
    gpu.make(ORDER)
    runpod.stall_the_tunnel()
    with ThreadPoolExecutor() as threads:
        copying = threads.submit(gpu.copy, ORDER.id, tmp_path / "track.flac")
        wait_until(lambda: runpod.stalled)  # the first of it has come
        later.passed += 5 * 60
        runpod.let_the_tunnel_go_on()
        failed = copying.exception(30)

    assert isinstance(failed, GpuFailed)
    assert str(failed) == f"The track {ORDER.id} was not copied within 5 minutes."
    assert not list(tmp_path.iterdir())
    gpu.copy(ORDER.id, tmp_path / "track.flac")  # it is on the GPU still
    assert [file.name for file in tmp_path.iterdir()] == ["track.flac"]


def test_the_port_of_the_tunnel_is_not_given_to_another_program_while_the_gpu_comes_up() -> None:
    port = _free_port()
    assert port < 32768  # where the ports begin that Linux gives away; a Mac's are higher still
    with socket.create_server(("127.0.0.1", port)):
        assert _free_port() != port


def test_a_gpu_that_is_released_while_runpod_still_creates_it_does_not_stay(
    runpod: FakeRunPod, gpu: RunPodGpu
) -> None:
    runpod.faults.slow = 1
    with ThreadPoolExecutor() as threads:
        renting = threads.submit(rent, gpu)
        assert runpod.creating.wait(30)
        gpu.release()
        assert isinstance(renting.exception(30), NotRented)
    assert len(runpod.created) == 1
    assert not runpod.pods


def test_what_goes_wrong_before_a_gpu_is_rented_is_said_and_can_be_tried_again(
    runpod: FakeRunPod, gpu: RunPodGpu, tmp_path: Path
) -> None:
    runpod.faults.unread_lists = 1
    with pytest.raises(CannotRent, match="Try again later"):
        rent(gpu)
    assert not runpod.created
    rent(gpu)

    (tmp_path / "a file").touch()
    with pytest.raises(CannotRent, match="The music folder cannot be used"):
        rent(RunPodGpu(KEY, tmp_path / "a file", may_rent=True, api=runpod.url))


def test_a_release_is_not_confirmed_until_runpod_has_listed_what_is_rented(
    runpod: FakeRunPod, folder: Path, gpu: RunPodGpu
) -> None:
    rent(gpu)
    runpod.faults.unread_lists = 1
    with pytest.raises(NotReleased):
        gpu.release()
    next_process = RunPodGpu(KEY, folder, may_rent=True, api=runpod.url)
    with pytest.raises(NotReleased):
        rent(next_process)
    next_process.release()
    rent(next_process)
    next_process.release()


def test_a_runpod_that_answers_slowly_is_not_waited_for(
    runpod: FakeRunPod, gpu: RunPodGpu, monkeypatch: pytest.MonkeyPatch
) -> None:
    late = Event()
    runpod.at_a_list = lambda: late.wait(60)  # the answer to gpunit's first question
    with monkeypatch.context() as patch:
        patch.setattr("syntone.gpu.runpod.ANSWERING", 2)
        with pytest.raises(CannotRent, match="RunPod takes too long to answer"):
            rent(gpu)
    assert not runpod.listed.is_set()  # it has not come yet
    late.set()
    assert not runpod.created

    runpod.at_a_list = lambda: None
    rent(gpu)


def test_no_stock_that_is_said_too_late_is_a_failure(
    runpod: FakeRunPod, gpu: RunPodGpu, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Within the time it is not known that nothing was rented. No other GPU is asked for then."""
    # The helper has to start and ask within this time: it is many times what that takes.
    monkeypatch.setattr("syntone.gpu.runpod.ANSWERING", 10)
    runpod.faults.slow = 10  # so the answer comes after the time, whenever it was asked for
    runpod.sell_out()
    with pytest.raises(GpuFailed, match="too slow to say"):
        rent(gpu)
    assert len([call for call in runpod.heard if call.startswith("POST")]) == 1
    gpu.release()
    assert not runpod.created
