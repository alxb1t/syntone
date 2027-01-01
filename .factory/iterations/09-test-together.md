# Iteration 9 — Test together · settled 2026-12-25

**The first real rentals, with the operator at the MacBook: real tracks made in the web app, heard in both apps, and the
proof that a GPU never stays on.** No cloud session and no `/build`: this is done by hand, together.

- **Where:** the MacBook. **Needs on `main`:** 1 to 8. **Follows:** [`docs/gpu.md`](../../docs/gpu.md) (iteration 4).
- **Where it stands:** two sessions were made on real GPUs on 2026-12-31, three tracks, then four, for $0.05 each. The
  guide has the times that they took. Left are [the four rentals](#the-four-rentals) and [the two trials](#the-two-trials)
  below: they take the place of the rentals, costs and sums that are drawn and counted here as they were planned.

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

## The four rentals

**Before the first**, go through [*Prepare*](../../docs/gpu.md#prepare) in the guide again, and write down the balance.
The four rentals together cost about $0.24, and by their limits at most $0.70. The first of the two trials is one more
rental, with a limit of $0.15.

Before each: say the price, wait for the yes. After each: [is it gone?](../../docs/gpu.md#is-it-gone) Then compare the
cost in Make with the [bill](../../docs/gpu.md#the-bill). Start with `make start`, open the app by the link that it says when
this browser has not had it yet, and keep a second terminal open on the log:

```sh
tail -F ~/Music/syntone/.gpunit/log
```

| | what | Make says about | limit | look at |
|---|---|---|---|---|
| 1 | nine tracks, one of each preset | $0.09 | $0.25 | each track lands in both apps while the next is made |
| 2 | three tracks; *Stop now* while the second is made | $0.05 | $0.15 | the pill says that the GPU is released; the tracks made before are there |
| 3 | three tracks; quit, with Ctrl-C in the terminal, while the second is made | $0.05 | $0.15 | `make start` ends only once the GPU is released; the next start says *Syntone was quit*, and how many tracks were kept |
| 4 | three tracks; Wi-Fi off while the first is made | $0.05 | $0.15 | the GPU stops itself |

What Make says is at $0.25 an hour. `make practice` shows how the first three look, for free.

**While the first one runs**, see that the Mac stays awake: `pmset -g assertions | grep caffeinate` prints a line, and
none any more after the release. Keep the lid open: [the guide](../../docs/gpu.md#while-a-gpu-is-rented) says why.

**Rental 4** needs a phone that is not on the same Wi-Fi, with RunPod's console open.

1. Take the limit of $0.15: that is what makes this test short. With $0.25 the GPU would run on for 39 minutes.
2. Once the first track is being made, switch the Mac's Wi-Fi off, and write down the time.
3. After a minute or two Make says that the session has failed, and that the release is not confirmed, with the reason:
   RunPod gave no answer. That is right: nobody could tell RunPod. Syntone tries again by itself, and Make says so. Leave
   the Wi-Fi off: this rental is to show that the GPU stops without the Mac.
4. On the phone the GPU still runs. It has to stop by itself within 18 minutes, and 32 minutes after it was asked for at the
   very latest. A stopped GPU stays in the list. What it costs there is [not known yet](../../docs/gpu.md#not-known-yet): the
   second trial below begins here.
5. Switch the Wi-Fi on. Syntone's next try deletes the GPU, and it leaves the list, too. That try comes within 5 minutes,
   and at once with *Release again*. Once the limit is spent, Make says *By now the GPU should have stopped itself*, and
   Syntone goes on trying all the same.

If it has not stopped after those 32 minutes, delete it on the phone, and go on with nothing until that is understood. In
any of the four, a GPU that has stayed on is a fault, and [the guide](../../docs/gpu.md#when-it-is-not) says how to end
it: no other rental until it is found.

## The two trials

They are for the two things that [only a real rental shows](../../docs/gpu.md#not-known-yet), the findings M2 and M5 of
[iteration 13](13-money-on-a-rental.md).

**Whether RunPod keeps its own stop time**, `stopAt`. Rent for one track with a limit of $0.15, with a phone as for rental 4:

1. As soon as Make says *starting*, switch the Mac's Wi-Fi off, and write down the time. Leave it off.
2. Watch on the phone when the GPU stops. About 18 minutes after our image began to run, some 23 minutes after it was asked
   for, it was the GPU's own stop time. That shows that this one needs no Mac from the start on. It does not show `stopAt`,
   for it comes later, 30 minutes after the GPU was asked for. Only a GPU whose image never runs shows it, and Syntone cannot
   ask for such a one.
3. A GPU that stops only at those 30 minutes was stopped by RunPod: `stopAt` works, and the GPU's own stop time did not.
   One that still runs after 32 minutes was stopped by nothing: delete it on the phone, and go on with nothing until that is
   understood.
4. Switch the Wi-Fi on. Syntone's next try deletes the GPU, or *Release again* does, as in rental 4. Then:
   [is it gone?](../../docs/gpu.md#is-it-gone)

**What a stopped GPU costs.** At the end of rental 4:

1. When the GPU has stopped itself, leave the Wi-Fi off until Make says *By now the GPU should have stopped itself*. Then
   quit Syntone, and wait until its helper is gone, too: `ps -p <number>`, with the number that the log has last. It tries
   once more, and ends. Only then switch the Wi-Fi on. Do not start Syntone: a start deletes the GPU.
2. An hour later, read [the bill](../../docs/gpu.md#the-bill), with `--days 2` in the place of `--days 1`, and write it down.
3. Ten hours later or more, read it again in the same way. An hour alone is half a cent, which a bill in whole cents does
   not show.
4. `make start`, which deletes it, and see that [it is gone](../../docs/gpu.md#is-it-gone).

If the second bill is higher, a stopped GPU costs money. Then a GPU that has stopped itself is to be deleted on the same
day, and `docs/gpu.md` and `src/syntone/gpu/runpod/money.py` are to say so.

What the rentals and the trials show goes into [*Not tried yet*](../../docs/gpu.md#not-tried-yet) and
[*Not known yet*](../../docs/gpu.md#not-known-yet) of the guide, and into the README, which both say that nobody has seen it.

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
