# Iteration 6 — Audition · settled 2026-12-25

**After a batch, the new tracks are judged one by one by key: like, keep or *not for me*. This iteration also joins the
Make page to the real GPU code, still without renting.**

- **Where:** a cloud session, at the same time as 5. **Needs on `main`:** 1, 2, 3 and 4.
- **Frame:** 14. `spec.md` section 6.4 (*Audition*) and 6.5 (its keys).

## What is made

| | what | why |
|---|---|---|
| 1 | the audition page: a card per track, the scrub bar, the three verdicts, the keys | frame 14 |
| 2 | undo for every verdict of this audition, one after another | one-key judging stays safe |
| 3 | the NEW tag, in the audition and in Library | what is not judged yet is visible |
| 4 | going on with an unfinished audition from Make | it can be stopped halfway |
| 5 | Make joined to the real GPU code: live prices, stock, the limit | iteration 9 only has to run it |
| 6 | a browser test of the whole path against a fake RunPod | the join is tested without renting |

## Decisions

| | decision | by |
|---|---|---|
| D1 | a new track is in the library at once, tagged NEW, and can play before it is judged | operator |
| D2 | a new track starts at 0:45; a verdict moves on to the next new one | operator |
| D3 | *not for me* is one key here, and `Z` takes it back; everywhere else it keeps its two steps | operator |
| D4 | the audition uses the one player, with the pulse on; the music from before goes on afterwards | operator |
| D5 | only a verdict removes NEW; a like or *not for me* given elsewhere counts, listening does not | agent |
| D6 | one audition holds all NEW tracks, also those of earlier batches | agent |
| D7 | practice mode and real renting use the same pages; the line in `.env` decides | agent |
| D8 | the pill keeps `GPU released` until no track is NEW, then goes to `GPU idle` | agent |
| D9 | a track shorter than 90 s starts at 0:00 | agent |

## Facts

- D2 and D3 confirm what `spec.md` section 6.4 proposes. The GPU's name on screen is the one RunPod returns.
- In the cinematic track the first beat is found after 11.4 s.
- The `verdicts` table has a *heard* field for this (iteration 1).

## Done when

- The page matches frame 14, and six tracks can be judged without the mouse.
- `Z` takes back every verdict in turn, *not for me* included.
- After leaving halfway and a restart, the unjudged tracks are still NEW.
- When none are NEW, the pill returns to `GPU idle` and the page offers `Make more`.
- After the audition, the music from before goes on.
- After a failed batch, the tracks that were made can be auditioned.
- One browser test goes from choosing presets to the last verdict against the fake RunPod.
- Nothing was rented.

## Open

Nothing.
