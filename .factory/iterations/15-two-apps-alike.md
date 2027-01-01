# Iteration 15 — Two apps alike · from the review of 2026-12-31

**The design says the two apps follow the same rules. In some places they had drifted apart. Now they do the same, and the
places where the rules exist twice are held together.**

- **Where:** the MacBook, in `web/src/` and `mac/`. **Needs on `main`:** 14.

## What is made

| | what | why | findings |
|---|---|---|---|
| 1 | the letter and digit keys of the web app work on any keyboard layout, as the Mac's do | with a Cyrillic layout L, K, X, Z and N did nothing | A2 |
| 2 | a pulse strength that the Mac app could not save is not written later over a newer one | what the other app had set since was lost | A1, C2 |
| 3 | Control Centre moves the place within a track of the Mac app, or the spec stops saying so | the design and the app disagreed | A4, O7 |
| 4 | *Not for me* acts at the same moment in both apps, and the background changes in the same time | at once on the Mac, after the save on the web; 4 s and 1 s | A5, A6 |
| 5 | Undo in the audition keeps what the Mac app said of the track since | it erased it | D5 |
| 6 | the time a track was made keeps its time zone | it was read back out of the id without one | A9 |
| 7 | the rules that exist twice are held by shared numbers where they can be, as the pulse is | most were held together by copied tests only | A7 |

## The findings

From the review of `main` at `c4fecd4`, each read twice: a reviewer found it, and a second reader tried to disprove it. The second reader's words are the check; where they correct the first, they count.

### A2 · The letter keys do nothing in the web app on a Cyrillic keyboard; on the Mac they work

`web/src/player/keys.ts:89` · medium · confirmed

- **What goes wrong:** With a Cyrillic layout the key L types another letter. The web app looks only at event.key, so nothing is liked; in the audition (web/src/audition/keys.ts:33) L, K, X, Z and N are all dead. On a French layout 1 to 4 without Shift set no pulse. The Mac copy, mac/Sources/SyntoneViews/Keys.swift:55-65, falls back to the place of the key and has a test for both layouts. The design says the keys are the same in both apps.
- **The way out:** One function in web/src/player/keys.ts that gives the Latin letter or digit: event.key when it is one, else by event.code. Use it in both key files, with the cases of the Mac's test.
- **The check:** web/src/player/keys.ts actionOf and web/src/audition/keys.ts look only at event.key; event.code occurs nowhere in web/src or web/browser. The Mac has the fall-back and a test (KeyTests.swift:62); spec.md 6.5 says the web keys are the same as the Mac's. Which layouts the operator uses was not checked.

### A1 · The Mac app keeps a pulse that was not saved, and later writes it over a newer one

`mac/Sources/SyntoneKit/Player.swift:281` · medium · confirmed

- **What goes wrong:** On the Mac, Calm is set to Off and the save fails (database locked for more than 5 s, or disk full). The Mac keeps Off in `strengths`; only a save that works takes it out (:386-388). Then the web app sets Calm to High, and that is saved. The Mac reads the library again, but showLibrary (:459) lays its old Off over it. Later a pulse key on a Driving track calls pulses.save(strengths) (:283), which writes the old Off for Calm over the web app's High. The web copy, web/src/player/by-track.ts:33-38, goes back to what the server has after a failure.
- **The way out:** When a pulse save fails, drop the strengths of that save unless they were changed again since, and show the library's value as the web app does. If trying again is wanted, drop an unsaved mood once a read shows that the other app has changed it.
- **The check:** InTurn.save only sets notSaved on an error; strengths is emptied only in haveSaved (Player.swift:384-390), showLibrary merges it over what was read (:459), and save(pulses:) writes every mood in it (LibraryFile.swift:73-80). Retrying with the next save is on purpose (comment :84-86) and the failure is told on screen, but nothing checks whether the other app changed the mood since. Needs a failed save first, so rare.

### C2 · A pulse strength that could not be saved is written later, over what the other app set since

`mac/Sources/SyntoneKit/Player.swift:283` · low · confirmed

- **What goes wrong:** In the Mac app Calm is set to High. The write is refused (SQLITE_BUSY after 5 seconds, or another schema version). InTurn keeps the refusal (InTurn.swift:30) and strengths["Calm"] stays in memory: haveSaved (line 384) clears an entry only after a write that worked. Later the web app sets Calm to Low. The Mac app reads Low, but showLibrary merges strengths over it (line 459) and still shows and plays High, so the two apps disagree. At the next change of any pulse in the Mac app, pulses.save(strengths) sends the whole dictionary, and Calm = High is written over the newer Low. A like does not behave so: saveLike drops the pending value after a refusal, and the web app's ByTrack does the same for a pulse.
- **The way out:** After a refused write, drop the strength as a like is dropped and show what the library has. Or keep it only until the next read that brings another value for that mood, so that what the other app wrote later wins.
- **The check:** Followed in the code. After a refusal `InTurn` sets only `notSaved` (mac/Sources/SyntoneKit/InTurn.swift:30) and does not call `onSaved`, so `haveSaved` (Player.swift:384-389) never clears `strengths`; the only other places that touch `strengths` are `setPulse` (:281, :283) and the merge (:459). `look` takes the read value into `stored.pulses` (:432-435), `showLibrary` puts `strengths` over it with `merge(strengths) { $1 }` (:459), and the next `setPulse` sends the whole dictionary (:283) to `save(pulses:)` (LibraryFile.swift:73), which runs `UPDATE moods SET pulse` for every mood in it. `saveLike` does drop the pending like after a refusal (Player.swift:353-358), and the web's `ByTrack` resets `wanted` and calls `refused` (web/src/player/by-track.ts:35-37). Keeping the strength is meant: the comment at Player.swift:84 says it is tried again with the next, and `aStrengthThatIsNotSavedIsToldAndTheMusicGoesOn` (mac/Tests/SyntoneKitTests/PlayerTests.swift:221) expects High to stay; no test has the other app set another value in between. One correction: the 'another schema version' trigger does not lead to the overwrite outside a test, because `reading` checks the version too (LibraryFile.swift:128), so the Mac app cannot read Low, and the server never lowers a version (database.py:237 refuses a newer one). Only a refusal that passes does it: busy for 5 seconds, a full disk, a disk that was away. Severity low stands.

### A4 · The place cannot be moved in Control Centre for the Mac app, though the design says so

`mac/Sources/SyntoneKit/MediaCentre.swift:30` · low · confirmed

- **What goes wrong:** The Mac app plays and the operator drags the bar in Control Centre. Nothing happens: the command is switched off, and ControlCentre.swift:8-10 has no seek. With the web app the same drag moves the place (web/src/player/media-keys.ts:26-31). The comment says the design has no way to do this, but docs/design/spec.md:254 says Control Centre moves within the track of 'this one or the Mac app'. Which of the two is wanted is not known.
- **The way out:** Decide which one holds. Either add a seek to the Mac's Player and allow the command, or correct the sentence in the design.
- **The check:** MediaCentre.swift:30 disables changePlaybackPositionCommand, and neither ControlCentre.Command nor the Mac's Player has a seek. The comment (8848738, 26 December) is older than the sentence in spec.md:254 (27dae2d, 31 December), which came with the web app's seek. Which is wanted stays open.

### O7 · The spec says that Control Centre moves within a track of the Mac app

`docs/design/spec.md:254` · low · confirmed

- **What goes wrong:** The line promises play, pause, skip and move within the track for 'this one or the Mac app'. The Mac app switches that off: mac/Sources/SyntoneKit/MediaCentre.swift:30 sets changePlaybackPositionCommand.isEnabled = false. Only the web app does it (web/src/player/media-keys.ts). A tester who follows the spec reports a bug that is a decision.
- **The way out:** Say that moving within the track is for the web player only.
- **The check:** mac/Sources/SyntoneKit/MediaCentre.swift:30 disables changePlaybackPositionCommand with a comment that the design has no such way, and ControlCentre.Command has only play, pause, toggle, next, previous. The web app handles seekto in media-keys.ts. Spec line 254 promises it for both.

### A5 · 'Not for me' acts at once on the Mac, and only after the save on the web

`mac/Sources/SyntoneKit/Player.swift:270` · low · confirmed

- **What goes wrong:** The database is busy for some seconds. On the Mac the track fades out at the press; on the web (web/src/player/player.ts:415-427) it plays on until the server has answered. When the save fails, the web app has changed nothing. The Mac has gone to the next track and taken this one out of the history: Previous does not lead back to it, and it does not come again before the next round of the shuffle, although it is still in the library.
- **The way out:** Choose one rule for both. If the Mac stays quick, put the turn back in Order when the save fails.
- **The check:** Player.notForMe calls order.remove before the save; on a refusal saveNotForMe only shows the library again. Order.remove has dropped the turns and leaves the track in round, so it waits for the next round. The web awaits the save before takeOut. The Mac test at VerdictTests.swift:327 accepts that the next track plays on, but does not look at Previous.

### A6 · After a press the background changes in 4 s on the web and in 1 s on the Mac

`web/src/background/Background.module.css:25` · low · confirmed

- **What goes wrong:** Next is pressed on Listen. The sound and the name change in 1 s, but the picture takes --fade-track, always 4 s, for Background.tsx has no fade. After four quick presses three pictures are still fading, and the one of the track that plays waits for the first of them. The Mac copy, mac/Sources/SyntoneKit/Scenery.swift:165, takes the player's own fade, given by mac/Sources/SyntoneViews/Background.swift:18.
- **The way out:** Give Background the player's fade as its animation time, as TrackName does. Or say in the design that the picture always takes 4 s, and change the Mac.
- **The check:** --fade-track is 4s (tokens.css:66) and the web Background gets no fade; the Mac passes player.fade, 1 s after a press. The web is as designed: spec.md section 7 says 4 s cross-fade and web/browser/background.spec.ts:143 tests it after Next, so the Mac departs from the text. Correction: of the three pictures at most two are fading.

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

### A7 · Most rules that exist twice are held together by copied tests only

`mac/Tests/SyntoneKitTests/OrderTests.swift:14` · low · confirmed

- **What goes wrong:** The pulse and the backdrop have number files in docs/ that both apps are tested with. The order, the selection with its nearest rule, and the sitting have none; the Mac's tests of them only say in a comment that they have the cases of the web app. Somebody changes how a removed track counts in the round in web/src/player/order.ts and in its test. All checks stay green, and the two apps shuffle by different rules. The copied tests were not compared case by case.
- **The way out:** One JSON file for each of these rules in docs/, with the steps, what chance gives, and the expected track or selection. Both test suites read it, as with docs/pulse.test-vector.json.
- **The check:** Only the pulse and the backdrop have number files that both suites read; the Mac's Order, Selection and Sitting tests name the web's test file in a comment, and no Makefile target compares them. By name the Order cases are the same 25 in both today. It is a risk of a later change, not a present fault.

## Decisions

| | decision | by |
|---|---|---|
| D1 | *Not for me* acts at once in both apps, as on the Mac: the operator hears the answer to the press | agent |
| D2 | the background changes in the time the spec gives; the app that differs from it follows | agent |
| D3 | Control Centre gets the place for the Mac app, as the web app has its seek bar since iteration 11 | agent |

## Done when

- `make check` is green, and `make check-mac`.
- Each finding below has a test that failed before its repair, or a line in the report that says why it has none or why it was refused.
- After a change of what the Mac app draws or of its sound: `make mac-cost`, `make mac-hour`, as `AGENTS.md` says.
