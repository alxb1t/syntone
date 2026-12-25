# Iteration 5 — Web Library · settled 2026-12-25

**The Library page: every track in a table, with filters, sorting, rename, like, *not for me*, and a list to bring tracks
back or delete them.**

- **Where:** a cloud session, at the same time as 6. **Needs on `main`:** 1, 2 (the player), 3 and 4.
- **Frame:** 08. `spec.md` section 6.3.

## What is made

| | what | why |
|---|---|---|
| 1 | the table, newest first; a click on a heading sorts, a second click turns the order | finding the tracks of the last batch |
| 2 | filters by category, by mood and favourites, with the count | as in the design |
| 3 | play from a row, then back to the selection | trying a track without losing the place |
| 4 | rename in place; category and mood from a small menu in the row | the operator puts right what the making got wrong |
| 5 | like, and *not for me* in two steps | the same as in the player |
| 6 | the *Not for me* list: bring back, and delete the file in two steps | nothing is lost by accident, and space can be freed |

## Decisions

| | decision | by |
|---|---|---|
| D1 | newest first, sorted by a click on a heading | operator |
| D2 | play in the table plays that track, then the selection goes on | operator |
| D3 | a track's category and mood can be changed in the table | operator |
| D4 | a *not for me* track can be deleted for good, in two steps | operator |
| D5 | delete is final, without the macOS Trash; it removes the audio and everything stored about the track | agent |
| D6 | the table's filters are its own; they never change what is being listened to, and hold while other pages are open | agent |
| D7 | a changed category changes the background's colour, not its shapes | agent |
| D8 | a track brought back keeps its name and its like | agent |
| D9 | the server deletes only a file inside the music folder, and only for a track marked *not for me* | agent |

## Facts

- A 5-minute track is 59 to 64 MB on disk (the three tracks, 2026-12-25).
- Frame 08 has no sorting, no menus on category and mood, and no delete: these are D1, D3 and D4.
- *Not for me* is a mark in the database and moves no file (iteration 1, D8).

## Done when

- The page matches frame 08, apart from the sorting, the two menus and *Delete file*.
- A new name, category or mood shows at once in the table, the player bar, Listen and the picker's counts.
- A track brought back still has its name and its like.
- *Delete file* removes the audio and the track's data, and works only on *not for me* tracks.
- Measuring a track again changes no name, category or mood.
- With 500 tracks the page opens and filters without a visible wait.
- The whole page works by keyboard.

## Open

Nothing.
