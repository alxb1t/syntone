"""The image's command: ACE-Step 1.5 behind the runner. `ace_step.py <folder> [<port>]`.

It asks for the GPU first, and ends when there is none. Then it answers on the port, downloads the
models into the folder and loads them. It runs in ACE-Step's own Python; the settings are those that
made the first tracks.
"""

import os
import subprocess
import sys
from pathlib import Path

import runner

MODELS = "ACE-Step/Ace-Step1.5"  # at Hugging Face
REVISION = "19671f406d603126926c1b7e2adc169acbcade22"
DIT, LM = "acestep-v15-turbo", "acestep-5Hz-lm-1.7B"
PARTS = (DIT, LM, "Qwen3-Embedding-0.6B", "vae")  # 10 GB; the repository may hold more


def main() -> None:
    folder, port = Path(sys.argv[1]), int(sys.argv[2]) if sys.argv[2:] else runner.PORT
    ask_for_the_gpu()
    folder.mkdir(parents=True, exist_ok=True)
    runner.serve(lambda: load(folder), folder, port)


def ask_for_the_gpu() -> None:
    import torch

    try:
        torch.cuda.init()
    except (AssertionError, RuntimeError) as wrong:
        why = str(wrong).splitlines()[0]
        sys.exit(f"There is no GPU here that PyTorch can use: {why}")


def load(folder: Path) -> runner.Make:
    models = folder / "checkpoints"  # where ACE-Step looks for them
    download(models)
    # It would fetch what is missing by itself, and not at the revision that is pinned.
    os.environ["HF_HUB_OFFLINE"] = "1"
    import soundfile
    from acestep.handler import AceStepHandler
    from acestep.inference import GenerationConfig, GenerationParams, generate_music
    from acestep.llm_inference import LLMHandler
    from acestep.model_downloader import check_main_model_exists

    if not check_main_model_exists(models):
        raise RuntimeError("The models are not downloaded: some are missing")
    dit, lm = AceStepHandler(), LLMHandler()
    said, loaded = dit.initialize_service(
        project_root=str(folder), config_path=DIT, device="cuda", offload_to_cpu=False
    )
    if loaded:
        said, loaded = lm.initialize(
            checkpoint_dir=str(models),
            lm_model_path=LM,
            backend="vllm",
            device="cuda",
            offload_to_cpu=False,
        )
    if not loaded:
        raise RuntimeError(said)

    def make(order: runner.Order, to: Path) -> None:
        params = GenerationParams(
            task_type="text2music",
            caption=order["prompt"],
            lyrics="[Instrumental]",
            instrumental=True,
            vocal_language="unknown",
            bpm=round(order["tempo"]),
            duration=order["length"],
            seed=order["seed"],
            inference_steps=8,
            shift=3.0,
            thinking=True,
            use_cot_caption=False,
            use_cot_language=False,
        )
        config = GenerationConfig(
            batch_size=1, use_random_seed=False, seeds=[order["seed"]], audio_format="flac"
        )
        result = generate_music(dit, lm, params=params, config=config, save_dir=None)
        if not result.success:
            raise RuntimeError(result.error or result.status_message)
        audio = result.audios[0]
        samples = audio["tensor"].float().cpu().numpy().T
        soundfile.write(to, samples, int(audio["sample_rate"]), format="FLAC", subtype="PCM_24")

    return make


def download(models: Path) -> None:
    """In a process of its own, because it alone may use the network."""
    command = ["hf", "download", MODELS, "--revision", REVISION, "--local-dir", str(models)]
    command += ["--quiet", "--include", *(f"{part}/*" for part in PARTS)]
    ended = subprocess.run(command, stderr=subprocess.PIPE, text=True)
    sys.stderr.write(ended.stderr)
    if ended.returncode:
        *_, why = ["hf does not say why", *ended.stderr.strip().splitlines()]
        raise RuntimeError(f"The models are not downloaded: {why}")


if __name__ == "__main__":
    main()
