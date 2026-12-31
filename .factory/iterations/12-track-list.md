# Iteration 12 — The tracks in the Mac app · from the test of 2026-12-31

**The Mac app played what chance chose, and only the web app could start one track. Now the panel shows the tracks of what is
played, and a click starts the one that is wanted.**

- **Where:** the MacBook, in `mac/`. **Needs on `main`:** 11. **Interrupts:** 9, whose last four rentals come after it.

## What is made

| | what | why |
|---|---|---|
| 1 | a list of the tracks of the current selection, over the player as the picker is; a quiet button beside the name of the track opens it, and the key `T` | the operator starts a certain track now and then, and had to open the web app for it |
| 2 | a row for each track: a mark on the one that plays, its name, NEW, its length, a heart | the same as Library in the web app says of a track, as far as it fits |
| 3 | a click on a row, or ↑ ↓ and Return, plays that track at once; the others follow by chance, each once before any repeats | the rule of the web app's `playTrack`, in `Order` and `Player` too |
| 4 | the Mac app reads `heard` | it could not tell which track is NEW |
| 5 | the window of a trial refuses the keyboard | macOS gives the keyboard to the window of an app that has started: while `AppTests` ran, what was typed at the Mac went to a trial, which beeps for a key that means nothing to it |

## Decisions

| | decision | by |
|---|---|---|
| D1 | the list has the tracks of the current selection, the newest first, and no filter: for all tracks, Everything is chosen in the picker | operator |
| D2 | a chosen track plays at once, also when the player was paused, and the list closes, as the picker closes after a choice | operator |
| D3 | the list covers the selection control too, and its heading names the selection; so it has 11 rows in view, not 10 | agent |
| D4 | the row of the track that plays already only goes on with it, where it is, as the web app's row does: it does not begin anew | agent |
| D5 | no scroll bar is drawn: with a mouse macOS would take its width from the rows. The row that is cut at the edge says that there are more | agent |
| D6 | without a track in the selection there is no list, and one that is open closes when its last track goes | agent |
| D7 | `T` closes the picker and opens the list; while the list is open the selection control is out of reach, so the two are never open at once | agent |
| D8 | Tab goes through the rows, as it goes through the cells of the picker; the button that closes the list is for the mouse and for VoiceOver, and the keyboard has Esc and `T` | agent |
| D9 | the keys of the player stay its own while the list is open: ← → skip, and the mark in the list follows | agent |
| D10 | a row is made when it comes near the view: with some hundred tracks the list took near a second to open otherwise. So VoiceOver has the rows in and near the view, and more as the list moves | agent |

## Done when

- `make check-mac` is green, and `make mac-cost` is within its limits.
- **By the operator:** the list opens by its button and by `T`; a click on a row and Return play that track at once, and the
  others follow; with many tracks it scrolls, and opens at the track that plays.
