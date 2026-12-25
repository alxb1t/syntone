# Iteration 8 — Mac app · settled 2026-12-25

**The Mac app itself, on top of iteration 7's sound: one window of 400 × 700 with its screens, the keys, the menu-bar
item and the app icon.**

- **Where:** the MacBook, in `mac/`. **Needs on `main`:** 7. **After it:** 9.
- **Frames:** 01 to 06. `spec.md` sections 3 to 5, 7 and 8.

## What is made

| | what | why |
|---|---|---|
| 1 | the player window, playing and paused | frames 01 and 02 |
| 2 | the picker, nothing matches, the empty library | frames 03, 04 and 05 |
| 3 | the menu-bar item and its popover, with *Open Syntone* and *Quit* | frame 06, and the way back to the window |
| 4 | the drawn background, moving slowly, on iteration 7's maths | the same picture as on the web |
| 5 | the keys, and a VoiceOver name for every control | as in the design |
| 6 | the app icon | the design has none |
| 7 | `make install-mac`: builds the app and puts it in Applications | it starts like any other app |

## Decisions

| | decision | by |
|---|---|---|
| D1 | closing the window leaves only the menu-bar item, without a Dock icon, and the music goes on | operator |
| D2 | the popover gets *Open Syntone* and *Quit* under a line | operator |
| D3 | the app opens paused, with the last selection | operator |
| D4 | the app icon is the menu bar's three bars, cream on the dark ground (`bg-0`), the middle one amber (`accent`) | operator |
| D5 | the menu-bar icon has the three bars and no underscore | agent |
| D6 | it does not start at login by itself; macOS's own Login Items can do it | agent |
| D7 | with the window closed the background is not drawn | agent |
| D8 | iteration 7's test window is removed | agent |
| D9 | native controls, `.ultraThinMaterial` and SF Symbols, as the design's hand-off asks; its HTML is the picture, not the structure | agent |
| D10 | `docs/design/tokens/Tokens.swift` is the starting point; it was never compiled | agent |

## Facts

- The design's order of authority: `spec.md`, then the HTML frames, then `tokens/`. The frames are drawn in Inter; the Mac
  uses SF Pro, so widths differ a little.
- The popover of frame 06 has no way to open the window or quit.
- The background needs no more than 10 frames a second (`spec.md` section 7).

## Done when

- The six screens match frames 01 to 06, apart from the wordmark, *Open Syntone* and *Quit*.
- The same track has the same background picture in the web and the Mac app.
- From any screen, changing what is playing takes two clicks.
- With the window closed the music goes on and the Dock icon is gone; *Open Syntone* brings the window back as it was.
- With Reduce Motion on, nothing drifts and fades become cuts.
- After an hour of playing, the app stays light on the processor; the limit is set from a first measurement.
- **By the operator:** a day of work with it, and it does not get in the way.

## Open

- The processor limit, until it is measured.
