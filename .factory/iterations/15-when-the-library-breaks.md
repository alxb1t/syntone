# Iteration 15 — When the library breaks · from the review of 2026-12-31

**When the library is missing, damaged or of another version, the server said the wrong thing or ended in a traceback. Now it
says what is wrong in one plain sentence, and two small holes in what it writes are closed.**

- **Where:** a cloud session, from the start, at the same time as 13 or 14, 16, 18 and 19, and as 20 on the MacBook. **Needs on `main`:** nothing that is not there.
  It meets 13 in `src/syntone/runner.py` and 14 in `src/syntone/server/`: the one that merges later joins.

## What is made

| | what | why | findings |
|---|---|---|---|
| 1 | a library that breaks while the server runs is told as that, with its own sentence | it said "Syntone does not answer", though it did | F6 |
| 2 | a music folder that is not there is not replaced by an empty library | a typing error in the path gave "No tracks yet" | F7 |
| 3 | trouble with the library at the start ends in one plain sentence | it ended in a Python traceback | F8 |
| 4 | a delete removes the row before the audio; the promise of `whole_file` for a power cut holds on macOS | a crash between the two left a row without audio | D3, D6 |
| 5 | Undo in the audition keeps what the Mac app said of the track since | it erased it | D5 |
| 6 | the time a track was made keeps its time zone | it was read back out of the id without one | A9 |

## The findings

From the review of `main` at `c4fecd4`, each read twice: a reviewer found it, and a second reader tried to disprove it. The second reader's words are the check; where they correct the first, they count.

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

### D5 · Undo in the audition erases what the Mac app said of the track since

`src/syntone/library.py:287` · low · confirmed

- **What goes wrong:** In the audition the operator keeps track T; the page remembers T as it was before, new. Later T is liked in the Mac app. Back on the audition page, Undo sends the remembered verdict new (web/src/audition/judging.ts:177), and set_verdict writes all three columns: liked becomes 0 and heard 0. The like from the Mac app is gone and T is NEW again. The list of what can be taken back is not refreshed when the page reads the library again and stays when the page is left. This may be meant, as the docstring says 'in place of all that was said before'.
- **The way out:** Let Undo take back only its own verdict: send it with the verdict it replaces, and have the server change nothing when the track's verdict is no longer that one.
- **The check:** takeBack sends the verdict the page remembered (web/src/audition/judging.ts:177), the route passes it on with no condition (src/syntone/server/audition.py:84-87), and set_verdict writes liked, not_for_me_at and heard (src/syntone/library.py:287-297), so a like given in the Mac app since is set to 0. given is left alone by withTracks (web/src/audition/rule.ts) and kept by close (judging.ts:136), and the test 'judged tracks stay until the page is left; what can be taken back stays after that' shows keeping it is meant; no test covers a verdict given elsewhere on a track that can be taken back. Whether it is a fault is a design decision: docs/library.md:122 says Undo makes the track NEW again.

### A9 · The time a track was made is read back out of its id, without the time zone

`src/syntone/runner.py:615` · low · confirmed

- **What goes wrong:** The id holds the local time without a zone (:477-479), and _new_track parses it to get made_at. In the hour that comes twice in autumn, a track made in the second one gets a made_at one hour too early. A track measured after a restart in another time zone is off by the difference. Both apps then show 'the newest first' in the wrong order. web/src/audition/rule.ts:94-95 also sorts by id, while the server sorts by made_at.
- **The way out:** Store the time in UTC in session_tracks when the making begins, and use that for made_at. The id stays a name only.
- **The check:** runner.py:615 strptime(id[:15]).astimezone() takes the first of the two equal hours and the zone of the measuring process; no zone is stored. Both apps and server/audition.py:62 sort by made_at, takeBack in rule.ts by id. Touches only tracks made in one hour a year, or left over and measured in another zone.

## Decisions

| | decision | by |
|---|---|---|
| D1 | a missing music folder is an error with the path in it; the folder is made only by the first start and by `make sample` | agent |
| D2 | `F_FULLFSYNC` is asked for on macOS only; on Linux `os.fsync` keeps the promise, and GitHub's run holds that | agent |
| D3 | the page's side of F6 is the sentence in the news and on the pill; the player's own words are iteration 16's | agent |

## Done when

- `make check` is green, here and on GitHub.
- Each finding below has a test that failed before its repair, or a line in the report that says why it has none or why it was refused.
