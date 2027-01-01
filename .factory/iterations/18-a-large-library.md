# Iteration 18 — A large library · from the review of 2026-12-31

**With some dozens of tracks nothing is felt. With thousands, each like would read and draw everything again. Now the work grows
with what changed, not with the size of the library.**

- **Where:** the MacBook, in `src/syntone/`, `web/src/` and `mac/`. **Needs on `main`:** 15.

## What is made

| | what | why | findings |
|---|---|---|---|
| 1 | a like, a name or a mood changes one row; the library is not read and drawn again | each change read the whole library | P2 |
| 2 | the Mac app reads the beats of a track when it needs them | it read all beats of all tracks after any write | P3 |
| 3 | the server tells whether the library changed without reading and hashing all of it every 2 seconds | each open page had it do so | P4, P7, P9 |
| 4 | the Library table puts into the page the rows that are near the view | it put every track in at once | P5 |
| 5 | the web player holds decoded only what plays and what comes next | two or three whole tracks were held | P6 |
| 6 | the clock and the pulse of the web player do less for each tick and each sample | four times a second to everybody; a search for every sample | P8, P10 |
| 7 | Listen does not draw the blurred page again at every refresh, if that is so | plausible, not measured | P1 |

## The findings

From the review of `main` at `c4fecd4`, each read twice: a reviewer found it, and a second reader tried to disprove it. The second reader's words are the check; where they correct the first, they count.

### P2 · Each like, rename or mood change reads the whole library again and draws every row again

`web/src/player/player.ts:524` · medium · confirmed

- **What goes wrong:** Like one track in Library. saved() empties the revision, so the next news (within 2 seconds) makes the page fetch all of /api/player. takeOver then puts in new categories and moods arrays. Every Row gets them as props, so memo fails for all rows, though nothing on screen differs. Coming back to the tab does the same, also when nothing changed (NewTracks.tsx:33). The cost grows with the library. many-tracks.spec.ts times only the press, not this later redraw.
- **The way out:** In takeOver, keep the old categories and moods arrays when they are equal. When the tab is seen again, ask for the news first and read the library only if the revision differs.
- **The check:** saved() sets revision '', NewTracks.tsx then calls readAgain, and takeOver spreads the answer with new categories and moods arrays. Library.tsx passes both to every memo Row, so memo fails for all. The visibilitychange handler calls readAgain without looking at the revision. Rows are redrawn only while Library is the open place.

### P3 · The Mac app reads all beats of all tracks after any write to the database

`mac/Sources/SyntoneKit/Library/LibraryFile.swift:203` · medium · confirmed

- **What goes wrong:** PRAGMA data_version changes with every write of the server, also to the session tables. Each time the Mac app reads every track and decodes its beats from JSON, about 600 numbers for five minutes. While Make waits for a free GPU the server writes at every try, each 30 seconds, for hours: the Mac app reads the whole library again each time, also paused with its window closed. During a session it does so at each step. All beats of all tracks stay in memory too. make mac-cost does not see it: its library is 12 tracks, and nobody else writes.
- **The way out:** Leave beats out of the list, and read those of one track when it is opened. That makes each such read cheap, whoever wrote.
- **The check:** Player.look() runs every 2 s, playing or not. hasChanged compares only the file's place and data_version, which any commit changes, and contents() then decodes the beats of every track. runner.py _rent writes set_maybe_rented and add_try at each try, every 30 s (NEXT_TRY). The time taken was not measured.

### P4 · Each open page has the server read and hash the whole library every 2 seconds

`src/syntone/library.py:208` · medium · confirmed

- **What goes wrong:** /api/session is asked every 2 seconds by each open tab, whatever its place. revision() reads a row for every track, turns all of them into one text and hashes it. new_tracks() goes through the tracks once more. This goes on all day with nothing changed, and grows with tracks times tabs. In the same answer _shown_track (server/make.py:216) decodes all beats of each track of the newest session, only for its name and whether it is new; also long after that session is over.
- **The way out:** Keep one connection that asks PRAGMA data_version, and compute the revision and the count again only when that has changed. Read the session's tracks without beats.
- **The check:** news() in server/make.py calls new_tracks() and revision() with no cache, and SessionProvider asks every 2 s in every place but /sample. _shown_track calls library.track(), which decodes the beats, also for a newest session long over. One correction: a browser may slow the timer of a hidden, silent tab.

### P7 · tracks(beats=False) still reads and sorts all the beats

`src/syntone/library.py:190` · low · confirmed

- **What goes wrong:** The option skips only json.loads. The query is still SELECT tracks.* with ORDER BY made_at, which has no index, so SQLite carries the beats through the sort and Python makes a text of each. That is about 5 KB a track, so some 25 MB at 5,000 tracks, for each /api/player and /api/audition. The second finding makes the first of them frequent.
- **The way out:** Name the columns, and leave beats out when it is not wanted.
- **The check:** _TRACKS in library.py selects tracks.*, tracks() orders by made_at DESC, id DESC, and database.py creates no index. beats=False only skips json.loads in _track. /api/player and /api/audition both call it so. The size in MB is an estimate.

### P9 · Each poll makes and removes the files of the write-ahead log, twice

`src/syntone/database.py:174` · low · confirmed

- **What goes wrong:** The server runs, a tab is open, and the Mac app is not. /api/session opens a connection for the sessions, closes it, and opens another for the library. When the last connection to a database in WAL mode closes, SQLite removes syntone.db-wal and syntone.db-shm, and the next one makes them again. So files come and go twice every 2 seconds, all day. This follows from how SQLite works; it was not watched on this Mac.
- **The way out:** Keep one connection open for as long as the server runs. The one proposed for the 2-second poll does it.
- **The check:** news() opens and closes open_sessions, then open_library, each a new WAL connection, and nothing in src/ keeps one open or sets a persistent log. That the last close removes both files is documented SQLite behaviour, not watched here. It does not happen while the Mac app is open or while the maker thread in runner.py _make holds its two connections.

### P5 · The Library table puts every track into the page at once

`web/src/library/Library.tsx:71` · medium · confirmed

- **What goes wrong:** All rows are made, each with its buttons and four subscriptions to the player. The note in many-tracks.spec.ts says 115 ms to filter or sort 500 tracks. If that grows evenly, it passes the test's own limit of 300 ms at about 1,300 tracks, and is over a second at 5,000. This is where a large library is felt first: opening Library, clearing a filter, sorting.
- **The way out:** Draw only the rows near the view, as the track list of the Mac app does. useRowFocus counts on neighbouring rows being there and has to change with it.
- **The check:** Library.tsx maps all tracks to Row with no windowing, paging or content-visibility; Row and PlayTrack have two subscriptions each. The 115 ms and 300 ms figures are quoted rightly. Times above 500 tracks are extrapolated only, and 500 is the size the plan asked for (.factory/iterations/05-web-library.md:47).

### P6 · The web player holds two or three whole tracks decoded in memory

`web/src/player/player.ts:807` · medium · confirmed

- **What goes wrong:** decodeAudioData gives the whole track as 32-bit numbers. Five minutes at 48 kHz are 115 MB, as shelf.ts says. The current and the next track are both held, so 230 MB, and a third one while it fades out. Make allows 10 minutes: then it is 460 MB, and up to 690 MB in a fade. It stays while the music is paused, for as long as the tab is open. The operator's Mac has 16 GB. The Mac app holds 5.5 seconds of each track.
- **The way out:** Fetch and decode the next track only in the last minute or so of the current one, and let go of it after a long pause. To read on piece by piece would solve it wholly, and is much more work.
- **The check:** arrange() loads the next track as soon as the current one sounds, the shelf keeps both, and a voice fading out still holds its buffer, so three during a fade. Output.pause only suspends the context and frees nothing. Make allows 600 s. Holding two is a written decision (.factory/iterations/02-web-player.md:58), so a known price.

### P8 · The web player's clock tells everybody four times a second

`web/src/player/player.ts:452` · low · confirmed

- **What goes wrong:** While it plays, count runs every 250 ms. Each time it writes the sitting to localStorage and calls every listener, though the pages show whole seconds. In Library each row has four listeners: with 5,000 tracks that is 80,000 calls a second in which nothing has changed. The timer also runs on while the music is paused, and before the first Play.
- **The way out:** Tell the listeners only when a whole second of the clock or of the place has changed. Keep the sitting every few seconds, at Pause and at pagehide. Run the timer only while it plays, with a slow one for the end of a sitting.
- **The check:** PlayerProvider sets the 250 ms timer at mount and clears it only at unmount. While sound plays goOn always returns a new sitting, so count() calls keep() and tell() each time, and tell() calls every listener; four per Library row is right. While paused count() returns early, so the timer costs almost nothing there.

### P10 · The pulse in the web app makes functions and searches the beats for every sample

`web/src/player/modulator.ts:64` · low · plausible

- **What goes wrong:** For each of 48,000 samples a second the audio thread makes a new function for forEach, and gainAt searches all beats by halves, about 10 steps. In a crossfade it does so for two tracks. This is steady work for hours, and may leave garbage to be collected on the one thread that must not wait. The Mac app keeps its place among the beats and makes one comparison. No dropout was seen or measured.
- **The way out:** Take the channels out of the loop and use plain loops. Remember the last beat and only go forward, as Pulse.swift does.
- **The check:** modulator.ts makes a forEach closure and gainAt does a binary search for each sample, while Pulse.swift only goes forward, as told. Waiting tracks return early and pause suspends the context. The harm is not shown: the browser's compiler may remove the closure, and no load, garbage or dropout was measured.

### P1 · Listen in the web app redraws the blurred page at every screen refresh

`web/src/background/Background.module.css:40` · medium · plausible

- **What goes wrong:** Listen is visible and a track plays for hours. Each of the five fields has two endless CSS animations, which the browser advances at each refresh, 60 or 120 times a second. The controls over them have backdrop-filter: blur(20px), so the blur is made again too. The drift is under 3 points a second. The design says 10 frames a second are enough, and the Mac app draws 2 for this very reason. So the web page takes GPU power for steps nobody can see.
- **The way out:** Move the fields 2 to 10 times a second, with the same numbers, from a timer that stops when the page is hidden or paused. Measure the GPU before and after.
- **The check:** Background.module.css has two endless animations per field, blur(20px) sits over them (parts/surface.css:23), and Scenery.swift:70 draws every 0.5 s, all as told. But spec.md section 7 itself prescribes these CSS animations for the web; its '10 fps is enough' is about SwiftUI and 'under 3 pt/s' is about the Mac window. The GPU cost was not measured and cannot be read from the code.

## Decisions

| | decision | by |
|---|---|---|
| D1 | each is measured first, on a sample library of 5,000 tracks made for the test: what is not felt there is left as it is, with the number in the report | agent |
| D2 | the table keeps the browser's own search and its keys; rows out of view are still reached by them | agent |

## Done when

- `make check` is green, and `make check-mac`.
- Each finding below has a test that failed before its repair, or a line in the report that says why it has none or why it was refused.
- `make mac-cost` is within its limits, and `make mac-hour` passes, since the sound and what is drawn change.
