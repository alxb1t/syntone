"""The image's command. PyTorch, ACE-Step and the download are stand-ins: see `fake_ace_step.py`."""

import json
import os
import shlex
import subprocess
import sys
import time
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
import soundfile

from syntone.gpu import Order
from syntone.gpu.runpod.remote import Remote

FAKE = Path(__file__).with_name("fake_ace_step.py")
SECRET = "the-secret-of-this-rental"
ORDER = Order(id="a-track", prompt="warm analogue pads", tempo=110.0, length=180.0, seed=530178416)


class Image:
    """The command as it runs on a GPU. `fault` is what goes wrong there."""

    def __init__(self, place: Path, fault: str) -> None:
        self.notes = place / "notes"
        self.notes.touch()
        (place / "tools").mkdir()
        fake = [sys.executable, str(FAKE), str(self.notes), fault]
        hf = place / "tools/hf"
        hf.write_text(f'#!/bin/sh\nexec {shlex.join([*fake, "hf"])} "$@"\n')
        hf.chmod(0o755)
        self.folder = place / "work"
        self.process = subprocess.Popen(
            [*fake, self.folder],
            env=os.environ
            | {"PATH": f"{hf.parent}{os.pathsep}{os.environ['PATH']}", "SYNTONE_SECRET": SECRET},
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )

    def remote(self) -> Remote:
        assert self.process.stdout
        return Remote(int(self.process.stdout.readline().split()[-1]), SECRET)

    def done(self) -> list[dict[str, Any]]:
        return [json.loads(line) for line in self.notes.read_text().splitlines()]


@pytest.fixture
def image(tmp_path: Path) -> Iterator[Callable[[str], Image]]:
    started: list[Image] = []

    def start(fault: str = "") -> Image:
        started.append(Image(tmp_path, fault))
        return started[-1]

    yield start
    for each in started:
        each.process.kill()
        each.process.communicate()


def once(ask: Callable[[], dict[str, Any]], passing: str) -> dict[str, Any]:
    """The first answer that is not `passing`."""
    end = time.monotonic() + 20
    while (answer := ask())["state"] == passing:
        assert time.monotonic() < end, answer
        time.sleep(0.02)
    return answer


def test_without_a_gpu_it_ends_at_once_and_says_so(image: Callable[[str], Image]) -> None:
    started = image("no GPU")
    out, said = started.process.communicate(timeout=20)

    assert started.process.returncode not in (0, None)
    assert said == (
        "There is no GPU here that PyTorch can use: Found no NVIDIA driver on your system.\n"
    )
    assert out == ""
    assert [each["what"] for each in started.done()] == ["gpu"], "nothing else was begun"


def test_the_pinned_models_are_downloaded_and_make_a_track(
    image: Callable[..., Image], tmp_path: Path
) -> None:
    started = image()
    remote = started.remote()
    assert once(remote.model, "loading") == {"state": "ready"}
    assert once(lambda: remote.track(ORDER), "making") == {"state": "made"}

    gpu, hf, dit, lm, made = started.done()
    assert [gpu["what"], hf["what"], dit["what"], lm["what"]] == ["gpu", "hf", "dit", "lm"]
    models = started.folder / "checkpoints"
    assert hf["arguments"] == [
        "download",
        "ACE-Step/Ace-Step1.5",
        "--revision",
        "19671f406d603126926c1b7e2adc169acbcade22",
        "--local-dir",
        str(models),
        "--quiet",
        "--include",
        "acestep-v15-turbo/*",
        "acestep-5Hz-lm-1.7B/*",
        "Qwen3-Embedding-0.6B/*",
        "vae/*",
    ]
    assert not hf["secret"], "a program that uses the network has no need of it"
    assert dit["project_root"] == str(started.folder)
    assert lm["checkpoint_dir"] == str(models)
    assert (hf["offline"], dit["offline"]) == (None, "1"), "ACE-Step downloads nothing itself"
    assert (made["caption"], made["bpm"]) == ("warm analogue pads", 110)
    assert isinstance(made["bpm"], int), "ACE-Step takes no other"
    assert (made["duration"], made["seeds"]) == (180.0, [530178416])

    track = tmp_path / "track.flac"
    track.write_bytes(b"".join(remote.audio(ORDER.id)))
    about = soundfile.info(track)
    assert (about.samplerate, about.channels, about.subtype) == (48_000, 2, "PCM_24")


@pytest.mark.parametrize(
    ("fault", "why"),
    [
        ("no network", "The models are not downloaded: huggingface.co is not reached"),
        ("half a model", "The models are not downloaded: some are missing"),
        ("too little memory", "Error initializing model: CUDA out of memory"),
    ],
)
def test_models_that_cannot_be_used_are_broken_and_say_why(
    image: Callable[[str], Image], fault: str, why: str
) -> None:
    assert once(image(fault).remote().model, "loading") == {"state": "broken", "why": why}


def test_a_track_that_the_model_cannot_make_says_why(image: Callable[..., Image]) -> None:
    remote = image().remote()
    order = Order(id="another", prompt="cannot be made", tempo=100, length=60, seed=1)
    failed = {"state": "failed", "why": "the lyrics are wrong"}
    assert once(lambda: remote.track(order), "making") == failed
