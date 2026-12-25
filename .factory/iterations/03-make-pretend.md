# Iteration 3 — Make, on a pretend GPU · settled 2026-12-25

**The whole Make page works without spending anything: choose presets, see the price, confirm, watch the session run.
A pretend GPU plays every case.**

- **Where:** a cloud session, at the same time as 2 and 4. **Needs on `main`:** 1.
- **Frames:** 09 to 13. `spec.md` sections 6.1 (the pill) and 6.4 (Make), without its *Audition* part.

## The flow

```
Choose ──▶ Confirm ──▶ waiting ─▶ starting ─▶ loading the models ─▶ making track i of n
  ▲          │ Back       │ no stock: try again                        │
  └──────────┘            └─▶ Give up, the batch kept                  ▼
                                          copying ─▶ done, GPU released ─▶ the summary
Stop now · spend limit · failure · quit ─▶ GPU released, finished tracks kept
```

## What is made

| | what | why |
|---|---|---|
| 1 | Choose: preset cards, count, edit for this run, new prompt, the batch with its live estimate and spend limit | frame 09 |
| 2 | nine starter presets, one per category and mood; save a new one; remove one in two steps | every cell of the picker can be filled |
| 3 | Confirm: the estimate, the limit and the highest hourly price; the only way to a rental | nothing is rented by accident |
| 4 | the running session: steps with durations, clock, cost, Stop now, a row per track | frame 11 |
| 5 | no stock, failed with *Make the missing n*, and *Release not confirmed* with *Release again* | frames 12 and 13; the last is described and not drawn |
| 6 | the session pill on every page | the GPU's state is never in doubt |
| 7 | practice mode: a pretend GPU with a scenario for each case, its time sped up | every path is tested for free |

**The scenarios:** a normal run · no stock, then a GPU · no stock, given up · a failure on a middle track · Stop now ·
the spend limit reached · the app quit mid-batch · a release that fails once.

**The presets:** the prototype's three prompts are Electronic Steady, Classical Calm and Cinematic Calm; six are written
in the same style: instrumental, even dynamics, no vocals, no drops. Tempos are picked so that a whole number of pulses
per beat lands near 16 a second.

## Decisions

| | decision | by |
|---|---|---|
| D1 | practice mode has its own folder and database, and the pill says `PRACTICE` | operator |
| D2 | closing the tab changes nothing; quitting Syntone releases the GPU; the next start says what was made | operator |
| D3 | the operator confirms a highest hourly price; any GPU that fits, up to it, is taken | operator |
| D4 | nine starter presets, one per category and mood | operator |
| D5 | a preset can be removed, in two steps | operator |
| D6 | the server runs the session and stores each step in the database; the page shows only what the server last confirmed with the provider, read every 2 s | agent |
| D7 | a track counts as made once it is copied and measured | agent |
| D8 | the estimate uses the price of the GPU most likely to be rented; the limit holds whatever GPU is taken | agent |
| D9 | the limit is $0.25 by default, in steps of $0.05, as designed | agent |
| D10 | one session at a time | agent |
| D11 | the GPU interface of iteration 1 is used as it is; if it must change, the plan of 4 is checked too | agent |
| D12 | this iteration adds the session table to the database | agent |
| D13 | until iteration 6 the summary's button opens Listen, not the audition | agent |

## Facts

- The estimate's formula and its worked example: `spec.md` section 6.4.
- The RTX 4090 was out of stock twice; an RTX A4500 (20 GB, $0.19 an hour) made a 5-minute track in about a minute.
- $0.19 was the community price; what the app rents costs $0.25 to $0.28 an hour, so six tracks are about $0.05 and
  $0.25 lasts an hour. The $0.19 figures below only test the formula.
- Set-up took about 5 minutes: install 2, model download 2, load 30 s.
- When the Mac sleeps or loses power, the app cannot release the GPU; the GPU's own stop at the limit is iteration 4's.

## Done when

- Every scenario ends with the pill at `GPU released` or `GPU idle`, except the failed release, which shows `Release not
  confirmed` until *Release again* works.
- Six 5-minute tracks at $0.19 an hour show about 11 min and $0.04; a $0.25 limit is reached after 79 min.
- Closing the tab changes nothing; quitting releases the GPU, and the next start says how many tracks were made.
- Practice tracks never appear in the real library.
- The five screens match frames 09 to 13.

## Open

Nothing. The highest hourly price is $0.30 by default (iteration 4, D1).
