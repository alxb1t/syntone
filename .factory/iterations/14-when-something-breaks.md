# Iteration 14 — When something breaks · from the review of 2026-12-31

**Both apps go on well when all is well. When the library, the disk or a track fails, they often say nothing, or the wrong thing.
Now each failure is told in plain words, where it happened, and the operator can go on.**

- **Where:** the MacBook, in `src/syntone/`, `web/src/` and `mac/`. **Needs on `main`:** 13.

## What is made

| | what | why | findings |
|---|---|---|---|
| 1 | when the music stops by a fault, Listen and the player bar say why | it stopped without a word | F4 |
| 2 | a track that cannot be played is named before the next one plays, in both apps | it was passed over silently | F5 |
| 3 | a library that breaks while the server runs is told as that, with its own sentence | it said "Syntone does not answer", though it did | F6 |
| 4 | a music folder that is not there is not replaced by an empty library | a typing error in the path gave "No tracks yet" | F7 |
| 5 | trouble with the library at the start ends in one plain sentence | it ended in a Python traceback | F8 |
| 6 | a change that was not saved is told where it was made | it was told elsewhere, or not at all | F10 |
| 7 | one track with bad beats is left out; the rest of the library plays in the Mac app | one bad value made the whole library unreadable | D4 |
| 8 | a delete removes the row before the audio; the promise of `whole_file` for a power cut holds on macOS | a crash between the two left a row without audio | D3, D6 |

## The findings

From the review of `main` at `c4fecd4`, each read twice: a reviewer found it, and a second reader tried to disprove it. The second reader's words are the check; where they correct the first, they count.

### F4 · On Listen and in the player bar the music stops and nothing says why

`web/src/player/player.ts:707` · medium · confirmed

- **What goes wrong:** The audio files are gone or cannot be decoded, or the script of the pulse does not load. Every track is tried, then the player sets isBroken and stands paused. Only Audition.tsx:196 reads isBroken, so Listen, Library and the bar just show a paused player, and Play pauses again without a word. When the server was quit the pill says so, but nothing joins that to the music. The Mac app does say "None of these tracks can be played."
- **The way out:** Show a line with role=alert on Listen and in PlayerBar while isBroken and not in an audition. When the server is away, say that instead.
- **The check:** player.ts:707 sets playing false and isBroken true; a search of web/src finds one reader outside the player, Audition.tsx:196, only during an audition. Listen.tsx, PlayerBar.tsx and Controls.tsx never read it. A pulse script that does not load fails every track through output.ready() at player.ts:809.

### F5 · A track that cannot be played is replaced by another one without a word, in both apps

`mac/Sources/SyntoneKit/Player.swift:528` · medium · confirmed

- **What goes wrong:** One FLAC is missing or damaged. The operator clicks that track in the Mac's track list, or presses its Play in the web Library, and another track starts, each time. The Mac drops the error with try? (line 561) and logs nothing; the web app (web/src/player/player.ts:716) writes only to the browser's console. A file that breaks off in the middle just ends early on the Mac. A damaged library is not noticed until all tracks fail.
- **The way out:** Keep the ids of the tracks that failed and tell it: "<name> cannot be played", in the Mac's notice and in the web app's row and bar. Log the error on the Mac.
- **The check:** Player.swift:561 drops the error with try?, .broken leads to passOver (:526-529), Told in Notice.swift speaks only when isBroken, and the Mac sources have no logger. Web: player.ts:687 and :716, console.error only. That the next track comes is specified (docs/design/spec.md:227) and tested; only the silence is the fault.

### F6 · A library that breaks while the server runs is shown as "Syntone does not answer"

`src/syntone/server/__init__.py:20` · medium · confirmed

- **What goes wrong:** While the server runs, syntone.db becomes unreadable or damaged, is locked for more than 5 seconds, or is upgraded by a newer Syntone. No handler takes sqlite3.Error, DatabaseRefused or OSError, so each request is a bare 500 with a traceback in the terminal. SessionProvider.tsx:33 treats every error as no answer, so the pill and Make say "Syntone does not answer", though it does. The good sentence of DatabaseRefused never reaches the page.
- **The way out:** Add handlers that answer 503 with a plain sentence in `detail`. Let the news keep that sentence, and say "does not answer" only when the request itself failed.
- **The check:** The only handlers in server/ for library errors are for NoSuchMood and NoSuchTrack (player.py); open_library raises the others at each request, and SessionProvider.tsx sets lost for every rejection. The lock case is overstated: in WAL mode a writer does not hold up reads, so a lock fails only writes, not the news.

### F7 · A library that is not there is replaced by an empty one, and both apps say "No tracks yet"

`src/syntone/library.py:136` · medium · confirmed

- **What goes wrong:** SYNTONE_FOLDER has a typing error, or the music folder was moved. The server makes the folder and a new database without a word, and the page says "No tracks yet". It also happens while it runs: open_library makes the folder at each request, so a folder that is moved away is back, empty, within 2 seconds and stands in the way of the real one. The Mac app (LibraryFile.swift:58) takes a missing file for an empty library, also after it had read hundreds of tracks. Neither names the folder. The tracks are safe but look lost.
- **The way out:** Make the folder and database only at the start, and print the folder when a new library is made. A request opens what is there or says that the folder is gone. On the Mac, say that there is no library in <folder>, above all when one was read before.
- **The check:** library.py:134-137 does mkdir(parents=True) and makes the database at every call, and /api/session calls it every 2 seconds while a page is open; no text names the folder. On the Mac LibraryFile.contents gives .empty for a missing file; the test aLibraryThatGoesAwayIsEmptyAndTheTrackPlaysToItsEnd asserts refusal == nil, so there it is a choice.

### F8 · At the start, all but one kind of trouble with the library ends in a Python traceback

`src/syntone/__main__.py:50` · medium · confirmed

- **What goes wrong:** SYNTONE_FOLDER is on a disk that is not plugged in or may not be written: mkdir raises PermissionError. Or syntone.db may not be read, is damaged or locked, or the disk is full: open_library (line 62) raises sqlite3.OperationalError or DatabaseError. main catches only DatabaseRefused, so the operator gets a traceback that ends with, for example, "unable to open database file", without the path or what to do.
- **The way out:** Catch OSError and sqlite3.Error around the opening, and exit with one sentence: the folder, the reason, and what to do.
- **The check:** mkdir (__main__.py:50) is outside the try that catches OSError, open_library (:62) has none, and main catches only DatabaseRefused (:43). database.py lets OperationalError and SQLITE_CORRUPT through. A file that is no database at all does get a good sentence (SQLITE_NOTADB, database.py:232).

### F10 · A change that was not saved is not told where it was made in the web app

`web/src/player/player.ts:146` · medium · confirmed

- **What goes wrong:** The save fails, as the database is locked or the server is gone. On Listen or in the bar (Controls.tsx:55) a like goes out again by itself, and after "Remove?" the track just plays on. "Not saved" stands only in the row of the track in Library. A pulse jumps back with nothing said anywhere. A selection stays on screen but is not saved, and only the console says so: at the next start the old one is back. The Mac app tells all of these in its notice.
- **The way out:** Put the selection and the pulse into notSaved too, and show one line on Listen and in PlayerBar, as Notice.swift does.
- **The check:** notSaved is read only in library/Row.tsx:29. A refused pulse only calls showPulse (player.ts:154); the selection's InTurn only writes to the console and leaves the screen as it is; Controls.tsx and Listen.tsx show nothing. When the server is gone the top bar's pill says 'Syntone does not answer', but nothing says that the change was not saved.

### D4 · One bad beats value makes the whole library unreadable for the Mac app

`mac/Sources/SyntoneKit/Library/LibraryFile.swift:214` · low · confirmed

- **What goes wrong:** One row of tracks has beats that is not a JSON list of numbers: a fault of a later server, a NaN that Python's json.dumps writes as NaN, or an edit by hand. The table only checks that beats is empty or not (src/syntone/database.py:55). The Mac app's read throws for that row, so contents() throws for all rows: the app says 'The library cannot be read: the beats of X are no list' every 2 seconds and has no track at all after a restart, while the web app plays on. Not checked: I found no way in measure.py to write such a value today.
- **The way out:** Leave out the one track instead of refusing the whole library, and add CHECK (json_valid(beats)) in the next upgrade.
- **The check:** The guard at mac/Sources/SyntoneKit/Library/LibraryFile.swift:213-215 throws inside the one query for all tracks, so contents() throws, seen is not set (LibraryFile.swift:57), and look() (Player.swift:410) reads again every 2 seconds (Player.swift:56) and keeps the refusal; after a restart the stored library is empty. The table checks only that beats is present (src/syntone/database.py:55) and no test in mac/Tests has such a row. The mechanism is certain, but it needs a bad value first and I found no code that writes one today: measure.py rounds finite floats from FLAC audio and library.py:396 writes them with json.dumps, so it takes a hand edit or a later fault.

### D3 · A delete removes the audio before the row is gone

`src/syntone/library.py:331` · low · confirmed

- **What goes wrong:** Library.delete unlinks the file inside the transaction and COMMIT comes after it. The server is killed, the power goes, or COMMIT fails between the two. The transaction rolls back: the row is there, still not for me, and the audio is gone, although the docstring says 'then all of it stays'. If the operator presses Bring back, the track is in the library of both apps with no audio: the web app gets a 404 and the Mac app passes it over each time, and nothing says why. Deleting it again works.
- **The way out:** Commit first and unlink after it, since a file without a row means nothing by docs/library.md; or keep the order and refuse Bring back when the audio is missing.
- **The check:** src/syntone/library.py:331 unlinks inside writing(), whose COMMIT is its last line (src/syntone/database.py:212), so a kill or a failed COMMIT between the two leaves the row without audio. bring_back (src/syntone/server/player.py:183) checks no file, the audio route answers 404 (player.py:143-147), and the Mac app passes over a track it cannot open (mac/Sources/SyntoneKit/Player.swift:526-528). Limits: the gap is a few statements wide; the docstring's 'then all of it stays' is said of OSError only, where it holds and is tested (test_a_track_whose_audio_cannot_be_removed_stays_as_it_was in tests/test_library.py), so the fix 'commit first' gives that promise up. Not checked: what the web player shows after the 404.

### D6 · whole_file's promise for a power cut does not hold on macOS: os.fsync is not F_FULLFSYNC

`src/syntone/files.py:46` · low · plausible

- **What goes wrong:** whole_file promises that a file 'stays there when the power goes' and calls os.fsync. On macOS that hands the data to the drive but does not make the drive write it. The power is cut right after a copy, on a Mac without a battery or with an empty one: the track's file can be empty or short while its name is there. _sort_tracks trusts 'a file there is whole' and sends it to be measured, where it fails for good as in finding 2. The same holds for SQLite, which Python opens without PRAGMA fullfsync. Not checked: what this Mac's drive really does on a power cut, and what Apple's SQLite in the Mac app does.
- **The way out:** On macOS call fcntl.fcntl(file, fcntl.F_FULLFSYNC) in _flush, and consider PRAGMA fullfsync = ON on the server's connections.
- **The check:** The code facts hold: src/syntone/files.py:46 calls os.fsync only, there is no F_FULLFSYNC and no PRAGMA fullfsync anywhere in src/ (only mac/Sources/hour/Busy.swift:70 uses F_FULLFSYNC), and the fsync manual page on this Mac says only F_FULLFSYNC asks the drive to flush to permanent storage. Missing: whether a power cut can leave a track's name with an empty or short file on this Mac's drive and APFS, which reading cannot show, and whether this Mac has a battery. After such a cut the rental is lost anyway, so at most the tracks copied in the last moments are at stake, and they would end as in finding 2.

## Decisions

| | decision | by |
|---|---|---|
| D1 | the words follow `docs/design/spec.md`: a failure is an alert, in the place where the operator looks then | agent |
| D2 | a missing music folder is an error with the path in it; the folder is made only by the first start and by `make sample` | agent |

## Done when

- `make check` is green, and `make check-mac`.
- Each finding below has a test that failed before its repair, or a line in the report that says why it has none or why it was refused.
