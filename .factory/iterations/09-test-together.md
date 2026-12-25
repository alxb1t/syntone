# Iteration 9 — Test together · settled 2026-12-25

**The first real rentals, with the operator at the MacBook: real tracks made in the web app, heard in both apps, and the
proof that a GPU never stays on.** No cloud session and no `/build`: this is done by hand, together.

- **Where:** the MacBook. **Needs on `main`:** 1 to 8. **Follows:** `docs/gpu.md` (iteration 4).

## The run

```
before   checks green on main · key in .env · image ready · balance read
  │
rental 1    1 track, about $0.03 ───── listen, look at the numbers
rental 2    9 tracks, about $0.07 ──── audition, then both apps
rentals 3–5 Stop now · quit · Wi-Fi off, about $0.15 ── is the GPU gone?
  │
a week without the old subscription ──▶ verdict ──▶ v1.0 ──▶ the prototype goes
```

## What is done

| | what | why |
|---|---|---|
| 1 | the price is said before each rental, and the operator's yes is awaited | nothing is rented without their go |
| 2 | after each rental RunPod itself is asked whether the GPU is gone | the app's own word is not enough |
| 3 | the estimate is compared with the real cost | the numbers in Make have to be right |
| 4 | the nine presets are heard, one track each | six of the prompts are new |
| 5 | both apps are open during the batch | the shared library is really tested |
| 6 | the pulse is judged by ear, Low and High too | 30 % and 75 % are guesses |

## Decisions

| | decision | by |
|---|---|---|
| D1 | first one track, then nine, one per preset | operator |
| D2 | three more short rentals break it on purpose: *Stop now*, quitting Syntone, Wi-Fi off | operator |
| D3 | small faults are fixed the same day with a test; a big one becomes a new iteration with its own plan | operator |
| D4 | the verdict comes after 7 working days without the old subscription | operator |
| D5 | after the verdict the prototype folder, its three JSON files beside the music and `.factory/seed/` go; the operator is asked again before each delete | operator |
| D6 | the version is called `v1.0` only after the verdict | agent |
| D7 | if a GPU stays on, everything stops until that is fixed | agent |
| D8 | the operator is asked again if the five rentals together would pass $1 | agent |
| D9 | for *Wi-Fi off* the limit is set low, so the GPU's own stop comes within minutes | agent |

## Facts

- 1 track: 6 min, $0.025 at $0.25 an hour. 9 tracks: 14 min, $0.06 to $0.07 at $0.25 to $0.28. The time to load the
  image is not in these figures and is not known yet.
- The $0.15 for the three short rentals is a guess.
- What this test meets for the first time: ACE-Step in our own image, gpunit with Syntone, the six new prompts.

## Done when

- A batch made in the web app plays in the Mac app without a restart.
- After each of the five rentals RunPod lists no GPU of ours.
- No rental cost more than its spend limit.
- The estimate was at most 20 % off, or its formula is corrected.
- Each of the nine presets has given a track that is kept, or has a new prompt.
- The operator has given the verdict.

## Open

- The time to load the image, and so the real set-up time.
