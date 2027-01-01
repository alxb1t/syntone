"""The image's command, `image/ace_step.py`, with stand-ins for what only the image has: PyTorch,
ACE-Step and Hugging Face's `hf`. `fake_ace_step.py <notes> <fault, or nothing> <folder>`. What is
called is written to the file `notes`, a line of JSON each."""

import json
import os
import runpy
import sys
from pathlib import Path
from types import ModuleType, SimpleNamespace
from typing import Any

import numpy as np

NOTES, FAULT = Path(sys.argv[1]), sys.argv[2]


def note(what: str, **how: Any) -> None:
    with NOTES.open("a") as notes:
        notes.write(json.dumps({"what": what} | how) + "\n")


def hf(arguments: list[str]) -> None:
    has_secret = "SYNTONE_SECRET" in os.environ
    note("hf", arguments=arguments, offline=os.environ.get("HF_HUB_OFFLINE"), secret=has_secret)
    if FAULT == "no network":
        sys.exit("some progress\nhuggingface.co is not reached")
    to = Path(arguments[arguments.index("--local-dir") + 1])
    included = arguments[arguments.index("--include") + 1 :]
    for part in ("a-model-that-is-not-needed", "vae") if FAULT == "half a model" else included:
        (to / part.split("/")[0]).mkdir(parents=True)


def ask_for_the_gpu() -> None:
    note("gpu")
    if FAULT == "no GPU":
        raise RuntimeError("Found no NVIDIA driver on your system.\nPlease install one.")


class Dit:
    def initialize_service(self, **how: Any) -> tuple[str, bool]:
        note("dit", **how, offline=os.environ.get("HF_HUB_OFFLINE"))
        if FAULT == "too little memory":
            return "Error initializing model: CUDA out of memory\n\nTraceback: ...", False
        return "ok", True


class Lm:
    def initialize(self, **how: Any) -> tuple[str, bool]:
        note("lm", **how)
        return "ok", True


class Sound:
    """As much of a tensor as is asked for: channels by samples."""

    def float(self) -> "Sound":
        return self

    def cpu(self) -> "Sound":
        return self

    def numpy(self) -> np.ndarray:
        return np.zeros((2, 48_000), dtype=np.float32)


def generate_music(dit: Dit, lm: Lm, params: Any, config: Any, save_dir: None) -> Any:
    note("generate", **vars(params), **vars(config))
    if params.caption == "cannot be made":
        return SimpleNamespace(success=False, error="the lyrics are wrong", status_message="")
    audio = {"tensor": Sound(), "sample_rate": 48_000}
    return SimpleNamespace(success=True, audios=[audio])


def has_every_model(folder: Path) -> bool:
    return {"acestep-v15-turbo", "vae"} <= {part.name for part in folder.iterdir()}


def module(name: str, **content: Any) -> None:
    sys.modules[name] = ModuleType(name)
    vars(sys.modules[name]).update(content)


if __name__ == "__main__":
    if sys.argv[3] == "hf":
        hf(sys.argv[4:])
    else:
        module("torch", cuda=SimpleNamespace(init=ask_for_the_gpu))
        module("acestep")
        module("acestep.handler", AceStepHandler=Dit)
        module("acestep.llm_inference", LLMHandler=Lm)
        module("acestep.model_downloader", check_main_model_exists=has_every_model)
        module(
            "acestep.inference",
            GenerationParams=SimpleNamespace,
            GenerationConfig=SimpleNamespace,
            generate_music=generate_music,
        )
        command = Path(__file__).parents[1] / "image/ace_step.py"
        sys.path.insert(0, str(command.parent))
        sys.argv = [str(command), sys.argv[3], "0"]
        runpy.run_path(str(command), run_name="__main__")
