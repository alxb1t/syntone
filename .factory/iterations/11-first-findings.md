# Iteration 11 — What the first real use showed · from the test of 2026-12-31

**The operator played with both apps for a day and made seven tracks on real GPUs. All of it worked. Eleven things were missing or
wrong, and this makes them right.**

- **Where:** the MacBook. **Needs:** 10. **Interrupts:** 9, whose last four rentals come after it.

## What is made

| | what | why |
|---|---|---|
| 1 | the Mac app opens with the last track, paused, where it stopped | it began each track anew |
| 2 | the media keys reach the web app's player when it was started last | they went to the Mac app, or nowhere |
| 3 | three more GPUs, the L4, the RTX PRO 4500 and the RTX 4090; asked for by the operator only | the three cheap ones were all taken for minutes |
| 4 | *Waiting for a free GPU*, with the ones that are tried | *waiting*, with a clock, did not say what for |
| 5 | *Syntone* and its icon in the browser's tab | it had neither |
| 6 | the estimate counts as long as the rentals took | it promised 8 minutes for what took 11 |
| 7 | a bar to move within the track, in the player bar and on Listen | only the audition had it, and a track of the library cannot be judged without |
| 8 | the preset under each name in Library | a new track has a name of its own, and nobody saw which preset it was |
| 9 | 10 minutes for a GPU to start, not 7 | the first two took 5 |
| 10 | a limit that is too low for the batch is told above *Review and rent*, with a button that raises it | the reason was small print under a dead button |
| 11 | while it waits, one press rents the dearer GPU that is free | the button led back to choosing, and to that dead button |

## Decisions

| | decision | by |
|---|---|---|
| D1 | the app opens paused: sound starts only when somebody asks for it | operator |
| D2 | the dearer GPUs are never rented unasked: the highest price stays $0.30, and a button raises it | operator |
| D3 | the place is kept beside the volume, in the app's own settings and not in the library: the web app has another one | agent |
| D4 | Chrome gives the media keys only to a page that plays an audio element, so one plays silence beside the Web Audio | agent |
| D5 | the lowest spend limits rise by 2 to 3 cents, for the longer start is taken off each limit first | operator |
| D6 | the one press that rents the dearer GPU also raises the limit to what the batch needs there; the button says the estimate and the limit | operator |

## Done when

- `make check-mac` and `make check` are green, and `make mac-hour` is within its limits.
- **By the operator:** all of them, tried by hand; then [the four rentals](09-test-together.md#the-four-rentals) of iteration 9.
