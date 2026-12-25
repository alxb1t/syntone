# Iteration 2 — Web player · settled 2026-12-25

**The Listen page plays the library endlessly, with the pulse locked to each track's beat; the same player is a bar
under Library and Make.**

- **Where:** a cloud session, at the same time as 3 and 4. **Needs on `main`:** 1.
- **Frames:** 07 for Listen; the player bar in 08 and 09; 03, 04 and 05 (Mac frames) for the picker, nothing matches
  and the empty library, by the same rules on the web. `spec.md` sections 2, 4, 5.2–5.4, 6.1, 6.2, 6.5, 7, 8.

## What is made

| | what | why |
|---|---|---|
| 1 | endless play: shuffle without repeats until every track has played, previous through the sitting's history, crossfade | no playlist to manage |
| 2 | the pulse on every detected beat, in four strengths | the point of Syntone |
| 3 | the pulse rule written down in `docs/pulse.md`, with test numbers as a data file | iteration 7 must pulse the same in Swift |
| 4 | the picker: categories by moods with counts, and Favourites | any change is two clicks |
| 5 | the drawn background, from `docs/design/background/backdrop.js` | each track has its own picture |
| 6 | the session clock, like, *not for me* in two steps, volume, the keys | as in the design |
| 7 | the states: paused, nothing matches, empty library | the design draws them for the Mac only |
| 8 | the player bar under Library and Make | the music goes on while tracks are managed or made |

## The pulse rule

- The gain dips between beats and is at its full level on every beat: `gain = 1 − depth × w(phase)`, `w` a raised
  cosine with `w(0) = 0`, as in the seed's `modulator.js` at sharpness 0.
- Between two neighbouring beats there is a whole number of pulses, `max(1, round(16 × gap in seconds))`, spread evenly
  over the gap. So the phase is 0 on every beat and never jumps.
- A stretch with no detected beat (the intro, the end, a hole) is one long gap: about 16 pulses a second.
- Strengths: Off 0, Low 0.30, Medium 0.50, High 0.75. A change of strength is smoothed over about 20 ms.
- Each playing track carries its own modulator, so both stay locked during a crossfade.

## Decisions

| | decision | by |
|---|---|---|
| D1 | the pulse follows each beat and bends between beats | operator |
| D2 | Medium is the prototype's 50 %; Low 30 % and High 75 % are guesses to check by ear; no sliders | operator |
| D3 | a press of Next or Previous, a new selection or *not for me* fades in 1 s; a track that ends fades over 4 s | operator |
| D4 | a sitting ends after 30 minutes paused; a reload keeps the clock | operator |
| D5 | a second press of Next during a fade acts at once, it does not wait | agent |
| D6 | every track is brought to −16 LUFS, a boost capped at 12 dB, as in the prototype | agent |
| D7 | the page opens paused on the last selection, since browsers block sound until a click | agent |
| D8 | a selection with one track repeats it, with the crossfade | agent |
| D9 | the music goes on when the place changes between Listen, Library and Make | agent |
| D10 | the volume is kept by the browser, not shared with the Mac app | agent |
| D11 | the clock's state is kept by the browser | agent |

## Facts

- With one straight grid, the share of beats more than a quarter of a pulse off: electronic 66 %, cinematic 57 %,
  classical 24 % (measured on the three tracks, 2026-12-25).
- The tracker's gaps are uneven: 171 of 577 in electronic and 172 of 464 in cinematic are over 10 % off the tempo; the
  shortest is 0.171 s, the longest 0.914 s. The rule above keeps all of them between 12 and 20 pulses a second.
- Cinematic has no detected beat in its first 11.4 s.
- The prototype makes a Next pressed during a fade wait for the fade's end (`player.js`, `playTrack`).
- The seed's `test_player.py` reads the gain back sample by sample from an offline render: the way to test the pulse.
- One decoded 5-minute track is about 115 MB in memory (48 kHz, stereo, 32-bit): keep the current and the next only.

## Done when

- In a recorded test the pulse peaks on every detected beat, within 2 ms, and its speed stays between 12 and 20 a second.
- Listen matches frame 07; the background matches `backdrop.test-vector.json`.
- The music plays on without a gap between the three places.
- The selection and the pulse strength are the same after a restart; a reload keeps the clock.
- Every control works by keyboard, and the focus is always visible.
- **By the operator, on the MacBook:** the three tracks are heard, and the pulse feels right, Low and High too.

## Open

- Until iteration 5 adds the list, a track marked *not for me* cannot be brought back in the app.
