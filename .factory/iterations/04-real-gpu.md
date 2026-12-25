# Iteration 4 — Real GPU code · settled 2026-12-25

**The code that rents a real RunPod GPU through gpunit, makes the tracks and releases it, written and tested without
renting anything.** The first real run is iteration 9.

- **Where:** a cloud session, at the same time as 2 and 3. **Needs on `main`:** 1.

## The shape

```
Syntone server ──▶ helper process ──gpunit──▶ RunPod GPU, our image
      ▲  key from .env │                        │ 1 load the models
      │                │ ◀── each track, as     │ 2 make a track
      └── status ──────┘     soon as it's done ─┘ 3 repeat, release
server gone ─▶ helper releases      Mac gone ─▶ GPU stops itself
```

## What is made

| | what | why |
|---|---|---|
| 1 | the real GPU behind iteration 1's interface: price and stock, rent, make a track, copy back, release | iteration 3's screens work with it unchanged |
| 2 | the helper process that holds the gpunit session | gpunit opens a session on a main thread only; the helper also outlives a crash of the server |
| 3 | the runner on the GPU, from the seed's `gen.py`, taking one track at a time | it made the first three tracks |
| 4 | the image: ACE-Step and PyTorch inside, gpunit's `boot.py` as entrypoint; the models download at each start | saves the 2 minutes of installing |
| 5 | a GitHub workflow that builds and publishes the image, started by hand; the session starts it with `gh api` | a broken image shows up now, for free |
| 6 | live prices and stock for the three GPUs | the estimate shows today's price |
| 7 | the spend limit turned into the GPU's own stop time | it holds even with the Mac off |
| 8 | no automatic sleep of the Mac during a rental | tracks and the release get through |
| 9 | `docs/gpu.md`: the steps of the first real run | iteration 9 follows it |

## Decisions

| | decision | by |
|---|---|---|
| D1 | the GPUs: RTX A4500, RTX A5000, RTX 4000 Ada; at most $0.30 an hour by default; RunPod's secure cloud | operator |
| D2 | the tools are in the image, the models download at each start | operator |
| D3 | GitHub builds the image in this iteration; it is public; based on Void Linux glibc by digest, on Ubuntu only if Void fails, with the reason written down | operator |
| D4 | the Mac does not fall asleep by itself during a rental; closing the lid still does | operator |
| D5 | the RunPod key is in `.env`, ignored by git, as `RUNPOD_API_KEY`; without it nothing can be rented, and Make says so | operator |
| D6 | each track is copied to the Mac as soon as it is made, its checksum compared | agent |
| D7 | gpunit `v0.12.4`, ACE-Step at `2e59c9d` and the models at `19671f4` are pinned | agent |
| D8 | a line in `.env` switches real renting on; until iteration 9 the app starts in practice mode | agent |
| D9 | the helper releases the GPU when the server goes away | agent |
| D10 | the stop time counts the start-up as spent: limit ÷ hourly price, less the longest wait for the GPU to come up | agent |
| D11 | the app itself asks again for stock every 30 s, as the design says; gpunit's own wait of 60 s is not used | agent |

## Facts

- RunPod's secure prices on 2026-12-25, 20 GB or more: RTX A4500 (20 GB) $0.25, RTX A5000 (24 GB) $0.27, RTX 4000 Ada
  (20 GB) $0.28, RTX 3090 $0.50, RTX 4090 $0.89 an hour. The prototype's $0.19 was the community price.
- gpunit rents the secure cloud only (`gpunit/runpod.py`), tries `gpus` in order, has `max_hourly`, and its pod stops
  itself at `ceiling`. The ceiling starts after the image is pulled, and the pull is billed too (`docs/usage.md`).
- gpunit's `session()` refuses any thread but the main one. After a failed release `.gpunit/pod` is kept and
  `gpunit down` finishes the job.
- ACE-Step 1.5 and its models are MIT. The models it needs are 10.1 GB: the DiT 4.8, the 1.7B LM 3.8, the embedding
  1.2, the VAE 0.3 (`huggingface.co/ACE-Step/Ace-Step1.5`).
- ACE-Step wants Python 3.11 or 3.12 and `torch 2.10.0+cu128`; it used 11.5 GB of GPU memory with the `vllm` backend.
- The setup that worked is not this image: it was RunPod's PyTorch 2.8 template, with ACE-Step installed at start.
- `boot.py` needs `python3` with its whole standard library, `openssh-server` and `ca-certificates` in the image.
- A large image outgrows a GitHub runner's disk unless unused toolchains are removed first, as gpunit's own
  `build-serve-image.yml` does.
- A cloud session cannot reach `huggingface.co` or RunPod by default, and needs neither here.

## Done when

- Every scenario of iteration 3 also passes here, against a fake RunPod.
- With the server killed mid-batch, the helper releases the GPU and the finished tracks are kept.
- For every limit that can be set, the worst case, start-up included, costs no more than the limit.
- GitHub has built the image, and it starts there without a GPU as far as asking for one.
- Without a key nothing can be rented, and Make says why.
- The key appears in no log, no database, no page and no image.
- Nothing was rented.

## Open

- Whether ACE-Step runs in this image on a real GPU: iteration 9.
