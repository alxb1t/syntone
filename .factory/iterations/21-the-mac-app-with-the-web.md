# Iteration 21 — The Mac app, with the web's words · from the review of 2026-12-31

**Iteration 16 wrote down what both apps must do: the sentence for a track that cannot be played, the moment and the time of a
change, the rules as shared numbers. Now the Mac app is built to them, its pictures go into the README, and the long measurements
are run.**

- **Where:** the MacBook, in `mac/`, at the same time as 14, 17 and 22 in the cloud. **Needs on `main`:** 16, 19 and 20.

## What is made

| | what | why | findings |
|---|---|---|---|
| 1 | a track that cannot be played is named before the next one plays, in the sentence of the spec | it was passed over silently | F5, the Mac's half |
| 2 | where the report of 16 says that the Mac differs from the spec: *Not for me* and the time of the background follow it | the two apps did not do the same | A5, A6, the Mac's half |
| 3 | the Mac's tests of the order, the selection and the sitting read the shared numbers that 16 wrote | they were copies of the web's tests | A7, the Mac's half |
| 4 | pictures of the Mac app in the README, from `make mac-pictures` | there was none | L2, the Mac's half |
| 5 | the tests with the real server come by its link, as a browser does. `mac/Tests/SyntoneKitTests/Server.swift` waits for the line `Open Syntone: …`, opens that link first with the same `URLSession` as its later questions, and keeps the cookie; `OpenPage.swift` opens the link before the page | since 14 the server takes a write only from who has its key, and shows the app to nobody else: `make check-mac` is red on `main` from then until this is done | S3 of [14](14-a-closed-door.md), the Mac's tests |

## The findings

From the review of `main` at `c4fecd4`, each read twice: a reviewer found it, and a second reader tried to disprove it. The second reader's words are the check; where they correct the first, they count.

### F5 · A track that cannot be played is replaced by another one without a word, in both apps

`mac/Sources/SyntoneKit/Player.swift:528` · medium · confirmed

- **What goes wrong:** One FLAC is missing or damaged. The operator clicks that track in the Mac's track list, or presses its Play in the web Library, and another track starts, each time. The Mac drops the error with try? (line 561) and logs nothing; the web app (web/src/player/player.ts:716) writes only to the browser's console. A file that breaks off in the middle just ends early on the Mac. A damaged library is not noticed until all tracks fail.
- **The way out:** Keep the ids of the tracks that failed and tell it: "<name> cannot be played", in the Mac's notice and in the web app's row and bar. Log the error on the Mac.
- **The check:** Player.swift:561 drops the error with try?, .broken leads to passOver (:526-529), Told in Notice.swift speaks only when isBroken, and the Mac sources have no logger. Web: player.ts:687 and :716, console.error only. That the next track comes is specified (docs/design/spec.md:227) and tested; only the silence is the fault.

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

### L2 · There is no picture anywhere

`README.md:1` · medium · confirmed

- **What goes wrong:** The project has two designed interfaces and a drawn background for each track. The README shows none of them, and the only images in git are the app icon. docs/design/README.md:25 says "there are no screenshots" and asks the reader to render HTML with a Chrome command. In ten minutes nobody does that, so the visual work is never seen.
- **The way out:** Put two pictures under the first paragraph: the Mac panel while it plays, and Make or Listen in the web app. Use the sample library and keep the files in docs/.
- **The check:** No tracked Markdown file embeds an image; the only tracked images are the app icon's PNGs and SVGs. Small error in the finding: the quote "there are no screenshots" is at docs/design/README.md:21, not 25.

## Decisions

| | decision | by |
|---|---|---|
| D1 | the long measurements are run once, for 20 and 21 together, after their merge: they need the MacBook's screen unlocked, and the operator wants to test in the morning | operator |
| D2 | a shared number that the Mac app does not meet is a fault of the Mac app, unless the spec says the web is wrong: then it goes back to the web, as a finding in the report | agent |

## Done when

- `make check-mac` is green, and `make check`.
- Each finding below has a test that failed before its repair, or a line in the report that says why it has none or why it was refused.
- `make mac-cost`, the short one, is within its limits before the merge.
- After the merge, with the screen unlocked: `MINUTES=20 make mac-cost` is within its limits and `make mac-hour` passes, on `main` with 20 and 21. A failure there is repaired before anything else.
- **By the operator:** the track list, and what 20 and 21 changed, tried once in the installed app.
