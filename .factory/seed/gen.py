"""Run on a CUDA pod inside ACE-Step's venv, cwd = the ACE-Step clone.

argv[1]: a job file (JSON): {"dit", "lm", "backend", "tracks": [{"name", "prompt", "bpm", "seconds", "seed", "out"}]}.
Each finished track appends one JSON line to <job>.results; the model load happens once.
"""
import json, os, resource, sys, time

sys.path.insert(0, os.getcwd())
import soundfile as sf
import torch
from acestep.handler import AceStepHandler
from acestep.llm_inference import LLMHandler
from acestep.inference import GenerationParams, GenerationConfig, generate_music

job_path = sys.argv[1]
job = json.load(open(job_path))
root = os.getcwd()
t0 = time.time()
dit = AceStepHandler()
msg, ok = dit.initialize_service(project_root=root, config_path=job["dit"], device="cuda", offload_to_cpu=False)
if not ok:
    sys.exit(f"DiT init failed: {msg}")
llm = LLMHandler()
msg, ok = llm.initialize(checkpoint_dir=os.path.join(root, "checkpoints"), lm_model_path=job["lm"],
                         backend=job.get("backend", "vllm"), device="cuda", offload_to_cpu=False)
if not ok:
    sys.exit(f"LM init failed: {msg}")
print(f"[fm] models loaded in {time.time() - t0:.1f}s", flush=True)

for t in job["tracks"]:
    if os.path.exists(t["out"]):
        continue
    torch.cuda.reset_peak_memory_stats()
    started = time.time()
    params = GenerationParams(
        task_type="text2music", caption=t["prompt"], lyrics="[Instrumental]", instrumental=True,
        vocal_language="unknown", bpm=t["bpm"], duration=t["seconds"], seed=t["seed"],
        inference_steps=8, shift=3.0, thinking=True, use_cot_caption=False, use_cot_language=False,
    )
    config = GenerationConfig(batch_size=1, use_random_seed=False, seeds=[t["seed"]], audio_format="flac")
    result = generate_music(dit, llm, params=params, config=config, save_dir=None)
    if not result.success:
        sys.exit(f"generation failed for {t['name']}: {result.error or result.status_message}")
    audio = result.audios[0]
    wav = audio["tensor"].float().cpu().numpy().T
    sr = int(audio["sample_rate"])
    sf.write(t["out"] + ".part", wav, sr, format="FLAC", subtype="PCM_24")
    os.replace(t["out"] + ".part", t["out"])
    line = {"name": t["name"], "out": t["out"], "started": started, "gen_seconds": round(time.time() - started, 1),
            "sample_rate": sr, "channels": wav.shape[1], "seconds": round(wav.shape[0] / sr, 2), "seed": t["seed"],
            "peak_rss_mb": round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024),
            "peak_mlx_mb": round(torch.cuda.max_memory_allocated() / 2**20)}
    with open(job_path + ".results", "a") as f:
        f.write(json.dumps(line) + "\n")
    print("[fm] " + json.dumps(line), flush=True)
print("[fm] ALL_DONE", flush=True)
