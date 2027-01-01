# Iteration 20 — The Mac app, by itself · from the review of 2026-12-31

**What the review found in the Mac app that needs nothing from the web app: one bad value that hid the whole library, a pulse
written over a newer one, no answer to Increase Contrast, and tests that touched the operator's Mac.**

- **Where:** the MacBook, in `mac/`, at the same time as 13 to 19 in the cloud. **Needs on `main`:** nothing that is not there. **After it:** 21.

## What is made

| | what | why | findings |
|---|---|---|---|
| 1 | one track with bad beats is left out; the rest of the library plays | one bad value made the whole library unreadable | D4 |
| 2 | a pulse strength that could not be saved is not written later over a newer one | what the other app had set since was lost | A1, C2 |
| 3 | Control Centre moves the place within a track | the design said so, and the app did not | A4, O7 |
| 4 | the beats of a track are read when it needs them | all beats of all tracks were read after any write | P3 |
| 5 | the app answers Increase Contrast | it did not | Y4, the Mac's half |
| 6 | the pulse can be changed without the keys 1 to 4 | VoiceOver and the mouse had no way | Y10 |
| 7 | the tests wait as long as the main thread is held, use a sound device of their own, do not count on where the mouse is, and stop only what they started | they could fail by chance, and played through the operator's output | T2, T6, T7, T8 |
| 8 | the font variant and the track fact that nothing uses go | dead code | X9 |

## The findings

From the review of `main` at `c4fecd4`, each read twice: a reviewer found it, and a second reader tried to disprove it. The second reader's words are the check; where they correct the first, they count.

### D4 · One bad beats value makes the whole library unreadable for the Mac app

`mac/Sources/SyntoneKit/Library/LibraryFile.swift:214` · low · confirmed

- **What goes wrong:** One row of tracks has beats that is not a JSON list of numbers: a fault of a later server, a NaN that Python's json.dumps writes as NaN, or an edit by hand. The table only checks that beats is empty or not (src/syntone/database.py:55). The Mac app's read throws for that row, so contents() throws for all rows: the app says 'The library cannot be read: the beats of X are no list' every 2 seconds and has no track at all after a restart, while the web app plays on. Not checked: I found no way in measure.py to write such a value today.
- **The way out:** Leave out the one track instead of refusing the whole library, and add CHECK (json_valid(beats)) in the next upgrade.
- **The check:** The guard at mac/Sources/SyntoneKit/Library/LibraryFile.swift:213-215 throws inside the one query for all tracks, so contents() throws, seen is not set (LibraryFile.swift:57), and look() (Player.swift:410) reads again every 2 seconds (Player.swift:56) and keeps the refusal; after a restart the stored library is empty. The table checks only that beats is present (src/syntone/database.py:55) and no test in mac/Tests has such a row. The mechanism is certain, but it needs a bad value first and I found no code that writes one today: measure.py rounds finite floats from FLAC audio and library.py:396 writes them with json.dumps, so it takes a hand edit or a later fault.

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

### P3 · The Mac app reads all beats of all tracks after any write to the database

`mac/Sources/SyntoneKit/Library/LibraryFile.swift:203` · medium · confirmed

- **What goes wrong:** PRAGMA data_version changes with every write of the server, also to the session tables. Each time the Mac app reads every track and decodes its beats from JSON, about 600 numbers for five minutes. While Make waits for a free GPU the server writes at every try, each 30 seconds, for hours: the Mac app reads the whole library again each time, also paused with its window closed. During a session it does so at each step. All beats of all tracks stay in memory too. make mac-cost does not see it: its library is 12 tracks, and nobody else writes.
- **The way out:** Leave beats out of the list, and read those of one track when it is opened. That makes each such read cheap, whoever wrote.
- **The check:** Player.look() runs every 2 s, playing or not. hasChanged compares only the file's place and data_version, which any commit changes, and contents() then decodes the beats of every track. runner.py _rent writes set_maybe_rented and add_try at each try, every 30 s (NEXT_TRY). The time taken was not measured.

### Y4 · Neither app answers Increase Contrast

`mac/Sources/SyntoneViews/Tokens.swift:34` · medium · confirmed

- **What goes wrong:** Increase Contrast is on in macOS. All colours of the Mac app are fixed and nothing reads `colorSchemeContrast`; the web has no `prefers-contrast` rule. Control edges on the drawn background stay at 16 % of text-1, about 1.5:1 on bg0. Picker cells keep the `line` edge, 1.4:1 on bg1, and empty cells keep their text at 62 %, about 3.1:1.
- **The way out:** With the setting on, use stronger edges for glassLine, line and line2, solid fills instead of glass, and less dimming: one switch in the tokens of each app.
- **The check:** No colorSchemeContrast, other reading of the setting, or prefers-contrast exists in mac/ or web/; Tokens.swift has fixed colours only. Recomputed: glassLine on bg0 1.52:1, line on bg1 1.42:1, empty cells (Picker.swift:158, Picker.module.css:100) 3.14:1. Not checked: whether macOS makes ultraThinMaterial more solid by itself. The spec does not promise this setting.

### Y10 · On the Mac the pulse can only be changed by the keys 1 to 4

`mac/Sources/SyntoneViews/TrackName.swift:110` · low · confirmed

- **What goes wrong:** A user of VoiceOver, Voice Control or a switch reads `Pulse low`, which is plain text without an action. Nothing on it says that keys change it, and nothing announces the new strength after a key. Without a keyboard it cannot be changed in this app. That there is no visible control is a decision of the design (spec.md, 5.1); that there is no accessible one is not said there.
- **The way out:** Keep the look, and add `accessibilityAdjustableAction` with a label, a value and a hint to that chip. Announce the strength when a key changes it.
- **The check:** TrackName.swift:110 is a Chip, a plain Text; the views call setPulse only from Keys.swift:82, and mac/Sources has no adjustable action, hint, menu command or announcement for it. spec.md:168 decides there is no pulse control and names the keys or the web app, so the web app remains a way without those keys.

### T2 · `until` in the Mac tests gives up after 60 s, though the main thread can be held longer

`mac/Tests/SyntoneKitTests/Recorder.swift:55` · medium · plausible

- **What goes wrong:** Most suites share the main thread. Commit 155817d says that the window tests hold it for more than a minute on a busy Mac, and mended this only in AppTests. The last kept log (mac/.build/tests.txt) shows a run of 115 s. When the thread is held for over 60 s and the condition needs one more turn on it, `until` finds its time over and says "it did not come", though nothing is wrong. `make check-mac` is then red by chance.
- **The way out:** Do not count the time in which the main thread was held: ask for a number of looks as well as for the 60 s. Or let the window tests run after the others.
- **The check:** until uses the wall clock only, and commit 155817d records a hold of over a minute that failed nine AppTests. But it looks at the condition before the time, so only a condition that needs yet another main-thread turn after the hold fails. No such failure of until itself is recorded.

### T6 · Mac tests need the built-in loudspeakers and play through the operator's own output

`mac/Tests/SyntoneKitTests/SystemLoudspeakersTests.swift:154` · medium · confirmed

- **What goes wrong:** `whenTheyAreGoneSoIsAllThatTheyPlayed` opens the Mac's default output, at volume 0. That may be Bluetooth headphones in use. The other tests need a device with the UID `BuiltInSpeakerDevice` (line 42), which a Mac without loudspeakers does not have. Lines 105 and 150 want no missed sound in real time while the other tests run, so a busy Mac can turn them red.
- **The way out:** Use the test's own device in line 159, too. Skip the suite, and say so, where there is no such device. Run it apart from the others, so that `missed == 0` is a fair demand.
- **The check:** Line 159 makes a plain Output(), which uses SystemLoudspeakers and so the Mac's default output (Loudspeakers.swift:96), against the suite's own comment; it is silent, at volume 0. The fixed UID (line 42) and missed == 0 (lines 105, 150) are there. Not proven: that a busy Mac turns these red, and what macOS does where the built-in device is missing.

### T7 · The mouse tests depend on where the operator's mouse is

`mac/Tests/SyntoneKitTests/Views/TestWindow.swift:221` · low · plausible

- **What goes wrong:** The test puts its invisible window 2 points left of and below the real mouse, then attaches the view again. SwiftUI believes the hover only when the real mouse is in the window. If the operator moves the mouse left or down by more than 2 points in between, the hover is not believed. WindowTests then waits 60 s and fails, and the first check in PickerTests, that nothing gets brighter, passes without having tested anything.
- **The way out:** Put the window so that the mouse is in its middle. After attaching, look again whether the mouse is still inside, and repeat if not.
- **The check:** TestWindow.swift:222 puts the window at the mouse minus 2 points and nothing looks again; the first check in PickerTests (line 265) would pass without any hover. But the view is attached in the same turn right after the mouse is read, so the time for a move is very short, and when SwiftUI looks at the real mouse is known only from the test's comment.

### T8 · A test class kills process numbers that may belong to somebody else by then

`mac/Tests/SyntoneKitTests/InstallTests.swift:12` · low · plausible

- **What goes wrong:** At the end SIGKILL goes to the number of each app that was started, also when that app ended long ago. macOS gives numbers out again. In the worst case a program of the operator is killed and loses unsaved work. This is very unlikely. AppTests does check first.
- **The way out:** Send SIGKILL only while `app.isRunning`, as AppTests does.
- **The check:** InstallTests.swift:12 sends SIGKILL without asking isRunning, and in anOlderCopyThatRunsIsAskedToEndAndReplaced that process has ended by then. The harm needs macOS to give out the same number again before the same test ends, through the whole range of numbers. Nothing in the code prevents it, but it is next to impossible.

### X9 · The Mac app carries a font variant and a track fact that nothing uses

`mac/Sources/SyntoneViews/Tokens.swift:91` · low · confirmed

- **What goes wrong:** isMono is never set to true, so both branches for a monospaced font (lines 113 and 119-125) are dead; the test only checks that it is false. Weight 300 in line 129 is not used either. Track.tempo (SyntoneKit/Library/Track.swift:17, LibraryFile.swift:207,219) is read from the database and used by no code but tests: the pulse goes by beats.
- **The way out:** Remove isMono with its two branches, the weight 300, and tempo with its column in the query; the column number of beats then goes from 9 to 8. Adjust TokensTests line 76, LibraryTests lines 52 and 63, and the tests that build a Track. Leave the unused s6, s7, s8, ok and fadeTrack: a test holds the whole set to the design file.
- **The check:** No TextStyle(...) or .with(...) in mac/Sources sets isMono or weight 300; the weights used are 200, 400, 500 and 600. tempo appears in mac/Sources only at Track.swift:17 and LibraryFile.swift:207,219, and only LibraryTests.swift:52,63 reads it.

## Decisions

| | decision | by |
|---|---|---|
| D1 | Control Centre gets the place, as the web app has its seek bar since iteration 11 | agent |
| D2 | the pulse is reached through the chip that names it, with no new control in the window: the design has none | agent |
| D3 | Increase Contrast uses the tokens with the higher contrast that the spec names; where 18 has not written them yet, this iteration does, and 18 follows | agent |
| D4 | the long measurements, `MINUTES=20 make mac-cost` and `make mac-hour`, are run once, after the merge of 21, for both Mac iterations | operator |

## Done when

- `make check-mac` is green, and `make check`.
- Each finding below has a test that failed before its repair, or a line in the report that says why it has none or why it was refused.
- `make mac-cost`, the short one, is within its limits, and `make mac-pictures` shows each changed state.
