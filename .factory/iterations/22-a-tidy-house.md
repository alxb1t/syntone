# Iteration 22 — A tidy house · from the review of 2026-12-31

**What is left of the review changes nothing the operator sees: tests in Chrome that can fail by chance, lines of the design that
the code has left behind, and code that nobody uses.**

- **Where:** a cloud session, after 18 in the same session's line, at the same time as 14, 17 and 21. **Needs on `main`:** 15 and 17:
  it changes the modules that they change. It has no code of the Mac app, so it waits for neither 20 nor 21.

## What is made

| | what | why | findings |
|---|---|---|---|
| 1 | the sound tests in Chrome wait for what they need | they needed presses within seconds of real music | T3, T9 |
| 2 | `tests/test_make_check.py` costs less | it ran `make check` 14 times | T10 |
| 3 | the spec says what the code does | lines were older than the code | O5, O9, O10 |
| 4 | one HTTP client in the web app | two treated errors differently | X1 |
| 5 | the player of the web app does not edit the library; the library does not write the sessions' table | two jobs in one module | A3, A10 |
| 6 | what nobody uses goes | the prototype's import as a command, code for tests only, a second way to set up the pretend GPU, copies | X2 to X8 |

## The findings

From the review of `main` at `c4fecd4`, each read twice: a reviewer found it, and a second reader tried to disprove it. The second reader's words are the check; where they correct the first, they count.

### T3 · Browser sound tests need presses within a few seconds of real music

`web/browser/player.spec.ts:138` · medium · plausible

- **What goes wrong:** "a second press during a fade" and "Pause during a fade" (line 222) must press within a real fade of 3 s. "afterwards the music goes on" (web/browser/audition-sound.spec.ts:209) must get from Play to `n` before second 5 of the music. `hears` (web/browser/music.ts:277) waits only the usual 5 s, while `comesTo` has 30. Playwright uses 75 % of the cores and does not try again. On a busy Mac the press comes too late and the test fails.
- **The way out:** Drive the audio clock in these tests, or use longer fades and tracks. Give `hears` the 30 s that `comesTo` has.
- **The check:** The code is as told: real 3 s fade (player.spec.ts:140-152, 223-234), second 5 (audition-sound.spec.ts:210-237), hears with the default 5 s, no retries. That a press is ever so late was not shown: web-browser runs alone in make check (.NOTPARALLEL), and no such failure is in the commit messages searched.

### T9 · Fixed short waits for "nothing happens" can miss the fault

`web/browser/audition-sound.spec.ts:288` · low · confirmed

- **What goes wrong:** The test waits 300 ms and then checks that the music did not go on. On a busy machine a wrong start would come later, and the test passes. The same at line 332, web/browser/audition-pages.spec.ts:233 (200 ms), tests/test_quit.py:182 (0.5 s), EndlessPlayTests.swift:371 (50 ms) and LibraryTests.swift:522 and :553 (100 and 200 ms).
- **The way out:** Wait for something that comes surely after the wrong event would have: so many seconds of the audio clock (`comesTo`), or an answer to a later request.
- **The check:** At audition-sound.spec.ts:288 and 332 expect.poll(...).toBe('suspended') passes at its first look, so a wrong start after 300 ms is not seen there; audition-pages.spec.ts:233, test_quit.py:182 and EndlessPlayTests.swift:371 have the same form. The two in LibraryTests.swift are another kind: they give a write time to begin to wait, and only check less when it has not.

### T10 · `test_make_check.py` runs `make check` 14 times, and once fetches all web packages

`tests/test_make_check.py:113` · low · confirmed

- **What goes wrong:** Each of the 12 faults runs all steps before its own, for the late ones also the web build and Chrome. The small copy already saves the reading of the pages. The test at line 128 really runs `npm ci`: without a network and without npm's cache it fails. `make_check` has no time limit, so a step that hangs holds the whole run. It is probably the slowest file; its time was not measured.
- **The way out:** Check the order of the steps with stand-in tools, as `test_no_step_can_rent_whatever_the_operator_has_set` does, and keep one or two real faults. Use a stand-in `npm` for the fetching, and give `subprocess.run` a time limit.
- **The check:** 12 faults, the clean copy and the packages test make 14 real runs (a 15th uses stand-in tools). The packages test removes the link and leaves an old .fetched, so web-packages in the Makefile runs the real npm ci; subprocess.run in make_check has no timeout. The duration was not measured.

### O5 · The spec tells the Mac app to draw the background in a way that was given up

`docs/design/spec.md:369` · low · confirmed

- **What goes wrong:** It asks for a TimelineView at 10 frames a second with five EllipticalGradients in a Canvas. The app draws with Core Animation layers (BackdropLayer.swift), at 2 frames a second while the fields drift and 10 only during a fade (mac/Sources/SyntoneKit/Scenery.swift:66-70). Whoever follows the spec undoes the work that keeps the energy use low.
- **The way out:** Describe the layer and the two rates, or refer to Scenery.swift.
- **The check:** Spec line 369 asks for TimelineView at 1/10 s and EllipticalGradients in a Canvas; neither TimelineView nor EllipticalGradient occurs in mac/Sources. BackdropLayer.swift uses CALayer and CAGradientLayer, and Scenery.swift:66-70 sets 0.1 s while fading and 0.5 s while drifting.

### O9 · The rule that ends a sitting is still marked as an open question

`docs/design/spec.md:63` · low · confirmed

- **What goes wrong:** The spec says '(assumption: or after 30 min paused; confirm)'. Both apps do it (mac/Sources/SyntoneKit/Sitting.swift:7, web/src/player/sitting.ts:10), and iteration 2 decided it. A reader asks the operator again, or takes the code for a guess.
- **The way out:** State the 30 minutes as the rule.
- **The check:** Spec line 63 still has '(assumption: or after 30 min paused; confirm)'. D4 in .factory/iterations/02-web-player.md:40 is the operator's decision of 30 minutes, and Sitting.swift:7 and web/src/player/sitting.ts implement it.

### O10 · The spec gives a button height for a popover that is gone

`docs/design/spec.md:118` · low · confirmed

- **What goes wrong:** It lists play as '72 (48 in the web player bar and the popover's 44)'. Since iteration 10 the Mac app is one small window from the menu bar, and the smaller popover with a play button of 44 no longer exists. Someone may look for it or build it again.
- **The way out:** Take out 'and the popover's 44'.
- **The check:** Spec line 118 still names the popover's 44. .factory/iterations/10-menu-bar-app.md:12 decided 'no second small popover', and the only PlayButton in mac/Sources is Transport.swift:13 at 72. Spec line 160 says the smaller popover belongs to the older frames, which softens it.

### X1 · The web app has two HTTP clients that treat errors differently

`web/src/player/library.ts:92` · medium · confirmed

- **What goes wrong:** player/library.ts (save, send, ask, lines 92-109) and web/src/session/api.ts:131 (ask) both send JSON to the same server. The one in session/api.ts reads the server's detail and throws Refused. The one in player/library.ts throws a plain Error with the status and drops the reason, so why a name or a delete was refused is lost before anyone can show or log it. If such an error is ever given to whyNot, it says 'Syntone did not answer', which is wrong; no code does that today. Any change to requests has to be made twice.
- **The way out:** Keep one request function that checks the answer and throws Refused, and let both JSON and audio calls use it. Do not just switch to the present session ask: its `body &&` drops false and '', so saveLiked(id, false) would send no body; test for undefined instead, and keep keepalive.
- **The check:** web/src/player/library.ts:96-109 and web/src/session/api.ts:131-152 are two clients to the same /api, and the first never reads the body. Correction: the only useful reason lost is the 409 of a delete (src/syntone/server/player.py:193); a refused name gets a bare 422 or 404. Callers log the status and show a fixed text, so nothing goes wrong today: duplication, nearer to low than medium.

### A3 · The web player is also the editor of the library

`web/src/player/player.ts:91` · medium · confirmed

- **What goes wrong:** One class of about 750 lines holds the order, the voices, the audition's guest and the sitting, and also rename, category, mood, not for me, bring back, delete, the unsaved values and the merging of what is read. Each shown edit goes through showChanged, showLibrary, go, follow and arrange (:564-:745), so a rename in Library starts a new arrangement of the sound. Whoever adds a field or an edit has to know about the voices and `gone`; whoever changes the sound has to know about unsaved edits.
- **The way out:** Move the library, its savers, saved, read and takeOver into a class of their own beside the player. The player gets the new list of tracks, and tells it only the selection and the pulse.
- **The check:** The class runs from :91 to :844 and holds all that is listed; rename goes through showChanged, showLibrary, go, follow to arrange. The harm is only the cost of changes: arrange leaves the sound as it is when both voices are in place. No wrong behaviour found.

### A10 · The library writes the table of the sessions, and the runner relies on it

`src/syntone/library.py:328` · low · plausible

- **What goes wrong:** Library.delete sets session_tracks.state to 'made'. The measurer in src/syntone/runner.py:520-524 uses that to tell a deleted track from one not in the library yet. session.py owns this table and does not know of this write. Somebody renames a state or adds another way to delete a track, and misses it; then the runner measures a track whose file is gone, and the session says that it could not be measured. No wrong result was found today.
- **The way out:** Give session.py a function that marks a track as deleted, on the same connection, and have the caller run both in one transaction.
- **The check:** The coupling is as told, but it is documented (Library.delete, runner.py:520, docs/library.md) and held by tests (test_library.py:539, test_runner_trouble.py:612 and :632). A renamed state would fail loudly on the table's CHECK (database.py) and in those tests. What is left is a second way to delete a track, which does not exist today, so the scenario cannot be shown.

### X2 · The one-time import of the prototype is still a command of the app

`src/syntone/prototype.py:1` · medium · plausible

- **What goes wrong:** The command (prototype.py 127 lines, __main__.py:31-33 and import_tracks from line 79, tests/test_import.py 354 lines, tests/prototype/*.json 1575 lines) moves the tracks of a throwaway prototype into the library. After that it has no use, yet about 2000 lines stay and each change to Library.add or the track columns must keep them working. Plan 09, decision D5, removes the prototype folder, its JSON files and .factory/seed/ after the verdict, but does not name this command or its tests.
- **The way out:** Add them to the same clean-up, with README.md:46-48 and docs/library.md:88-89. Safe only once the operator has confirmed that the import is done (the library was not looked at). The options heard, liked and not_for_me_at of Library.add stay: sample.py sets them too.
- **The check:** The facts hold: import_prototype is called only by __main__.py:80-87 and tests/test_import.py, the sizes are right, and D5 in .factory/iterations/09-test-together.md:39 does not name the command. Missing: proof that it has no use any more. Whether the import was run is not visible in the code, D5 keeps the prototype until the verdict, and docs/library.md:88 documents importing again to bring back a deleted track.

### X3 · measure_track and Library.set_measured are used by tests only

`src/syntone/measure.py:44` · low · confirmed

- **What goes wrong:** The runner, the import and the sample measure first and call library.add(new, measured). Nothing in src calls measure_track (measure.py:44-47), and it is the only caller of set_measured (library.py:254-255) there. A reader has to assume a second path, where a track is measured after it was added. The app has none.
- **The way out:** Delete both, and the import of Library in measure.py. Move tests/test_measure.py:163 to measure(), and the uses in tests/test_library.py (223, 251, 354, 439) to add with a measurement or to another setter.
- **The check:** In src, measure_track appears only at its definition and set_measured only at its definition and in measure_track; runner.py:528-529, prototype.py and sample.py pass the measurement to library.add. Fix note: tests/test_measure.py:163 tests that a like set during measure_track is not lost, so that test goes with the function rather than moving to measure().

### X4 · The pretend GPU can be set up in two ways

`src/syntone/gpu/pretend.py:130` · low · confirmed

- **What goes wrong:** The options in_stock, unconfirmed_releases and takes say the same as Scenario.tries_without_stock, Scenario.unconfirmed_releases and Scenario.takes. Only tests set them; gpu/choose.py:14 passes the clock and calls play. The two do not mean quite the same: the option counts from now on, the scenario adds to the counter at each rental. tests/test_runner.py:39-43 has to use both at once.
- **The way out:** Let the constructor take clock, scenario and rented_before, and drop in_stock and takes, which a scenario covers. Keep a way to say that releases of an earlier rental are not confirmed, for tests need that one.
- **The check:** PretendGpu.__init__ (pretend.py:130-143) turns in_stock and takes into a Scenario itself; src builds it only in gpu/choose.py:14 with a clock. The option sets _unconfirmed_releases while rent adds the scenario's number (line 171), so tests/test_runner.py:37-43 needs both. The cost is in tests only, and tests/gpu_contract.py:31-33 asks for in_stock, so the fix needs an adapter there.

### X5 · The most tracks of a prompt is written down twice

`web/src/parts/Count.tsx:5` · low · confirmed

- **What goes wrong:** MOST = 5 here and MOST_TRACKS = 5 in web/src/make/numbers.ts:10 are one rule, tied by a comment only. If one is changed, 'Make the missing' fills in a count that the control cannot reach, or splits a batch that would fit. The default label 'Tracks' of Count is also used only by the sample page and a test; the app always passes a label.
- **The way out:** Give Count the limit as a property, passed from HowMany (web/src/make/cards.tsx:36), or import one constant in both. Make aria-label required.
- **The check:** Count.tsx:5,17 uses its own MOST, missing.ts:27-46 uses MOST_TRACKS, and only the comment in numbers.ts:10 ties them. Both are 5 today, so nothing is wrong yet. The server has the bound a third time (src/syntone/server/make.py:52, le=5). The only app use of Count, cards.tsx:36, passes a label.

### X6 · Field has an edited state that the app never shows

`web/src/parts/Field.tsx:8` · low · confirmed

- **What goes wrong:** Only the sample page sets edited (web/src/sample/Sample.tsx:100,176-181). The real 'edited for this run' is a textarea with its own class .edited (web/src/make/cards.tsx:136, web/src/make/Make.module.css:175). So the sample shows a look that is not the one in use, and a change there has no effect in the app.
- **The way out:** Remove the property, .edited in Field.module.css:18 and that part of the sample row. Field is then an input with one class, and no app screen changes.
- **The check:** The four app uses of Field (Row.tsx:64, NewPrompt.tsx:67 and 134, AmountField.tsx:19) never set edited; only Sample.tsx:100 does. Correction: the look is the same accent edge, declared a second time in Make.module.css:175. The design lists this state for Field (docs/design/spec.md:148), so removing it departs from the text of the spec.

### X7 · inWords is a copy of tracks

`web/src/listen/Picker.tsx:181` · low · confirmed

- **What goes wrong:** inWords and tracks (web/src/session/words.ts:46) give '1 track' or '3 tracks' with the same code. NoTrack.tsx even imports the copy from the picker. A change to the wording in one leaves the other behind.
- **The way out:** Delete inWords and import tracks from session/words in Picker.tsx (lines 59, 119) and NoTrack.tsx (line 33), as library/Filters.tsx does. The library.tracks used beside it is a property, so the names do not clash.
- **The check:** Picker.tsx:181 and session/words.ts:46-48 have the same expression, and NoTrack.tsx:6 imports the copy from ./Picker. Seven other modules already import tracks from session/words, and no local name clashes in the two files.

### X8 · Gpu.rent hands over the rental twice

`src/syntone/gpu/__init__.py:107` · low · confirmed

- **What goes wrong:** The rental goes to report with each step, and is returned at the end as well. The runner (runner.py:442), the only caller in the app, ignores the returned one. Every implementation and every fake must still keep both in agreement, and a reader has to find out which one counts.
- **The way out:** Let rent return None, and drop `return rental` in pretend.py and runpod/__init__.py. The tests that use the result (tests/gpu_contract.py:62,80, tests/test_runpod.py:128, tests/test_runpod_money.py:170) take it from report. This is a trade: the tests get a little longer.
- **The check:** runner.py:442 drops the result and _report keeps the rental at Step.STARTING (line 456); no other code in src calls Gpu.rent. pretend.py:181 and runpod/__init__.py:139 return the same object that they reported. The fix touches more tests than listed: the rent helper in tests/gpu_contract.py:46, tests/test_runner_trouble.py:53-59 and 372, and tests/on_the_clock.py:60.

## Decisions

| | decision | by |
|---|---|---|
| D1 | nothing that the operator sees changes; a finding that would need that is refused, with the reason | agent |
| D2 | the prototype's import stays until the operator says the prototype may go (X2) | operator |

## Done when

- `make check` is green, here and on GitHub.
- Each finding below has a test that failed before its repair, or a line in the report that says why it has none or why it was refused.
