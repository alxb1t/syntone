# Iteration 16 — When the music stops, and the same rules twice · from the review of 2026-12-31

**The web app stopped without a word, passed a broken track over in silence, and did some things at another moment than the Mac
app. Now it says what happened, its keys work on any keyboard, and the rules that both apps have are written down as numbers.**

- **Where:** a cloud session, from the start, at the same time as 13 or 14, 15, 18 and 19, and as 20 on the MacBook. **Needs on `main`:** nothing that is not there.
  **After it:** 17 in the same session's line, and 21 on the MacBook, which builds the Mac's half to what this one writes down:
  so the first phase writes that down, and is pushed before the rest.

## What is made

| | what | why | findings |
|---|---|---|---|
| 1 | when the music stops by a fault, Listen and the player bar say why | it stopped without a word | F4 |
| 2 | a track that cannot be played is named before the next one plays, in the web app; the sentence is in `docs/design/spec.md` for the Mac app | it was passed over silently, in both apps | F5, the web's half |
| 3 | a change that was not saved is told where it was made | it was told elsewhere, or not at all | F10 |
| 4 | the letter and digit keys work on any keyboard layout, as the Mac's do | with a Cyrillic layout L, K, X, Z and N did nothing | A2 |
| 5 | *Not for me* acts at once, as on the Mac; the background changes in the time the spec gives | after the save on the web; 4 s against 1 s | A5, A6, the web's half |
| 6 | the rules that exist twice are written as shared numbers, as the pulse is, and the web's tests read them | most were held together by copied tests only | A7, the web's half |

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

### F10 · A change that was not saved is not told where it was made in the web app

`web/src/player/player.ts:146` · medium · confirmed

- **What goes wrong:** The save fails, as the database is locked or the server is gone. On Listen or in the bar (Controls.tsx:55) a like goes out again by itself, and after "Remove?" the track just plays on. "Not saved" stands only in the row of the track in Library. A pulse jumps back with nothing said anywhere. A selection stays on screen but is not saved, and only the console says so: at the next start the old one is back. The Mac app tells all of these in its notice.
- **The way out:** Put the selection and the pulse into notSaved too, and show one line on Listen and in PlayerBar, as Notice.swift does.
- **The check:** notSaved is read only in library/Row.tsx:29. A refused pulse only calls showPulse (player.ts:154); the selection's InTurn only writes to the console and leaves the screen as it is; Controls.tsx and Listen.tsx show nothing. When the server is gone the top bar's pill says 'Syntone does not answer', but nothing says that the change was not saved.

### A2 · The letter keys do nothing in the web app on a Cyrillic keyboard; on the Mac they work

`web/src/player/keys.ts:89` · medium · confirmed

- **What goes wrong:** With a Cyrillic layout the key L types another letter. The web app looks only at event.key, so nothing is liked; in the audition (web/src/audition/keys.ts:33) L, K, X, Z and N are all dead. On a French layout 1 to 4 without Shift set no pulse. The Mac copy, mac/Sources/SyntoneViews/Keys.swift:55-65, falls back to the place of the key and has a test for both layouts. The design says the keys are the same in both apps.
- **The way out:** One function in web/src/player/keys.ts that gives the Latin letter or digit: event.key when it is one, else by event.code. Use it in both key files, with the cases of the Mac's test.
- **The check:** web/src/player/keys.ts actionOf and web/src/audition/keys.ts look only at event.key; event.code occurs nowhere in web/src or web/browser. The Mac has the fall-back and a test (KeyTests.swift:62); spec.md 6.5 says the web keys are the same as the Mac's. Which layouts the operator uses was not checked.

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

### A7 · Most rules that exist twice are held together by copied tests only

`mac/Tests/SyntoneKitTests/OrderTests.swift:14` · low · confirmed

- **What goes wrong:** The pulse and the backdrop have number files in docs/ that both apps are tested with. The order, the selection with its nearest rule, and the sitting have none; the Mac's tests of them only say in a comment that they have the cases of the web app. Somebody changes how a removed track counts in the round in web/src/player/order.ts and in its test. All checks stay green, and the two apps shuffle by different rules. The copied tests were not compared case by case.
- **The way out:** One JSON file for each of these rules in docs/, with the steps, what chance gives, and the expected track or selection. Both test suites read it, as with docs/pulse.test-vector.json.
- **The check:** Only the pulse and the backdrop have number files that both suites read; the Mac's Order, Selection and Sitting tests name the web's test file in a comment, and no Makefile target compares them. By name the Order cases are the same 25 in both today. It is a risk of a later change, not a present fault.

## Decisions

| | decision | by |
|---|---|---|
| D1 | *Not for me* acts at once in both apps, as on the Mac: the operator hears the answer to the press. When the save fails, the track comes back and the failure is told | agent |
| D2 | the background changes in the time `docs/design/spec.md` gives. Where the Mac is the one that differs, this iteration writes that in its report, and 21 changes the Mac | agent |
| D3 | the shared numbers are files beside `docs/pulse.test-vector.json`, one for each rule that both apps have: the order, the selection, the sitting. The web's tests read them here; the Mac's tests read them in 21 | agent |
| D4 | no Mac code is written here: a cloud session cannot build or test it. What the Mac app must do is written into the spec and the shared numbers | agent |

## Done when

- `make check` is green, here and on GitHub.
- Each finding below has a test that failed before its repair, or a line in the report that says why it has none or why it was refused.
- The report names, for 21: the sentence of F5, which app differs from the spec in A6, and each file of shared numbers.
