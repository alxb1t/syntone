# Iteration 10 — The app in the menu bar · from the test of 2026-12-30

**The first test together showed that one surface is enough on the Mac: the player opens under the menu bar, and the web app
does the rest. Two things that looked wrong go with it.**

- **Where:** the MacBook, in `mac/`. **Needs on `main`:** 8. **Interrupts:** 9, whose rentals come after it.

## What is made

| | what | why |
|---|---|---|
| 1 | the player of iteration 8 as the panel under the menu-bar item; no window, no Dock icon, no second small popover | the operator wants the popover and the web app, and no third thing |
| 2 | the same padding, 24, on each side | the popover of macOS cut off 13 on each side of the old one |
| 3 | the bars in the menu bar 16 high instead of 10 | they were smaller than all icons beside them |
| 4 | *Syntone* with a capital letter in Applications and wherever macOS names it | the operator's wish |
| 5 | the pulse control goes; a quiet chip says how strong the pulse is | it is changed seldom, and took a whole row |
| 6 | the mood of the track sets the pulse, in both apps, and each track of a crossfade keeps its own | nobody has to think of it |

## Decisions

| | decision | by |
|---|---|---|
| D1 | the panel replaces the window of iteration 8 (its D1 and D2) | operator |
| D2 | the panel is the app's own and not an `NSPopover`: no arrow, no cut edges, and the tests open the very same one | agent |
| D3 | 400 × 600: the title bar and the pulse row are gone, and a picker of 8 categories still fits | agent |
| D4 | *Quit* is a quiet icon at the bottom right, for there is no Dock icon and no menu | agent |
| D5 | opening the app opens the panel; a start at login does not | agent |
| D6 | the mood of a track sets its pulse: Calm Low, Steady Medium, Driving High. The keys 1 to 4 and the web app's control change it for that mood, in both apps | operator |

## Done when

- `make check-mac` and `make check` are green, and `make mac-cost` and `make mac-hour` are within their limits.
- **By the operator:** the panel opens and closes by the bars, by a click elsewhere and by Esc, on each screen; the keys work in
  it; the bars are as large as their neighbours.
