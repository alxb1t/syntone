# Iteration 13 — Money on a rental · from the review of 2026-12-31

**The spend limit holds, but a session that ends badly can still spend all of it for nothing, and does not always say why. Now a
release is tried again by itself, a full disk ends the session, and what went wrong is told.**

- **Where:** begun on the MacBook, ended in a cloud session, at the same time as 15, 16, 18 and 19, and as 20 on the MacBook.
  **Needs on `main`:** nothing that is not there. **After it:** 14, in the same session's line. **Interrupts:** 9, whose last four rentals come after it.

## What is made

| | what | why | findings |
|---|---|---|---|
| 1 | the keeper tries an unconfirmed release again by itself, with growing pauses, until it is confirmed or Syntone ends; *Release again* only makes the next try come at once | after two minutes without Wi-Fi the GPU ran to its stop time, because nobody pressed | M1 |
| 2 | why a release failed is kept, logged, sent with the news and shown on Make | a missing key made *Release again* a dead end that said nothing | F1 |
| 3 | a track that cannot be written to this Mac's disk ends the session with that reason, and the free space is looked at before a GPU is rented | on a full disk the rest of the batch was made, paid for and lost | D1, F2 |
| 4 | the server refuses a limit and a batch above a greatest value, and the page does too | `25` for `0.25` is what a sleeping Mac then spends | M6, and the ceiling of S3 |
| 5 | the maker tries a busy database again for a bounded time | one busy database for 5 seconds ended a paid session | C1 |
| 6 | a track whose measuring failed for a reason that can pass is measured again at the next start | it was lost for good, its audio without a row | D2 |
| 7 | Make says, while a GPU is rented, that the lid stays open | a closed lid spends the whole limit | M3 |
| 8 | a request that RunPod refuses for another reason than stock is shown as what it is | it said "All GPUs are taken now", for ever | F3 |
| 9 | a session whose end cannot be written ends, and says so | it said "Measuring what was copied" for ever | F9 |
| 10 | tests for the three time limits of a rental and for the clock that goes on while the Mac sleeps | a change could break them and all tests stay green | T1, T5, T4 |
| 11 | the shortest session is counted from the times that were measured, and the spec's formula and its example are right | the "lowest limit that works" could be too low for one track | O4, O1, O8, A8 |
| 12 | the three places that say "only the confirmation rents" name the second button | *Rent the L4 now* rents too | O2 |
| 13 | after a hard power-off Syntone asks RunPod before it says "released"; the stop time does not go by the Mac's time of day alone | two small holes beside the limit | M4, M7 |

## Decisions

| | decision | by |
|---|---|---|
| D1 | the greatest limit is $5.00 and the greatest batch 45 tracks (nine presets of five); both live in one place on the server, and the page reads them | agent |
| D2 | the keeper's pauses grow as the lone helper's do, up to 5 minutes, and it goes on past the GPU's own stop time, until the release is confirmed or Syntone ends. Changed after the first review: it stopped trying there, but that the GPU has stopped itself is not known (M2), and a stopped one is still to be deleted | agent |
| D3 | a full disk ends the session at once; it does not wait for space, since each minute of waiting is paid | agent |
| D4 | no release when macOS announces sleep, in this iteration: the sentence on Make is the guard. The Mac app stays without GPU code | agent |
| D5 | whether RunPod carries out the stop time while the Mac is off (M2), and whether a stopped GPU bills its disk (M5), can only be seen on a real rental: they go on the operator's list, and `docs/gpu.md` says what is not known | agent |

## The findings

From the review of `main` at `c4fecd4`, each read twice: a reviewer found it, and a second reader tried to disprove it. The second reader's words are the check; where they correct the first, they count.

### M1 · An unconfirmed release is tried again only when somebody presses the button

`src/syntone/runner.py:334` · medium · confirmed

- **What goes wrong:** A batch runs with a limit of $0.30 and nobody at the Mac. The Wi-Fi drops for two minutes. After 60 s of silence `_wait` gives the GPU up (SILENCE, gpu/runpod/__init__.py:291) and the session fails. The keeper asks for the release: one DELETE, no second try in gpunit, no answer. The keeper then waits on `self.again`, which only POST /api/release or a quit sets; the helper waits in `server.asks()` (gpu/runpod/__main__.py:217). The Wi-Fi returns and nobody asks again. The GPU runs to its own stop time, up to 49 minutes, and the whole limit is spent for a session that needed $0.05. Same for one HTTP 500 to the delete, or a release at `make start` before the network is up. A new `make start` can also end the old lone helper that was retrying by itself: it finds the turn taken and leaves (__main__.py:221). Nothing calls the operator: the page's alert is only for who looks, and the Mac app says nothing of a GPU.
- **The way out:** Let the keeper try again by itself while the release is unconfirmed, with growing pauses as the lone helper does, until it is confirmed or the stop time has passed. `Release again` then only makes the next try come at once.
- **The check:** In src/syntone/runner.py `again` is set only by `release_again` (line 129, reached from `POST /api/release` at server/make.py:165-169) and by `quit` (line 270); after a failed release the keeper waits on it (line 334) and the helper blocks in `server.asks()` (gpu/runpod/__main__.py:217). gpunit's `down` sends one DELETE with no second try (lifecycle.py:195, runpod.py:297), and the page calls `releaseAgain` only from the button in web/src/make/NotReleased.tsx; no notification exists in web, server or Mac app. The claim that a new `make start` ends the old lone helper depends on timing: it leaves only if its pause ends while the new helper is in its one try (`turn.take(0)`, __main__.py:221). Notes: docs/gpu.md:114-124 (rental 4) describes this very course as the expected one, and with a 5-minute start the loss is about $0.26, not the whole $0.30.

### F1 · Why a GPU could not be released is thrown away, so "Release again" can be a dead end

`src/syntone/runner.py:341` · high · confirmed

- **What goes wrong:** Syntone crashes while a GPU is rented. At the next start the key is missing from .env. RunPodGpu.release raises "A GPU may still cost money, and is not released. There is no RunPod key. Add it...". _release catches it and neither logs nor keeps it; /api/session only says `unconfirmed`. Make shows "The provider has not confirmed..." with "Release again", and each press fails the same way without saying that the key is missing. RunPod was never asked. A refused key or a helper that cannot start gives the same card. The GPU can go on costing money until it stops itself.
- **The way out:** Keep the text of the error in the run, log it, send it in `release` of the news and show it in NotReleased.tsx. Have the helper send RunPod's last answer with `released: false`.
- **The check:** runner.py:341-347 logs only what is no GpuError and keeps no text; make.py:127-131 sends two booleans; NotReleased.tsx has one fixed sentence, so NO_KEY (runpod/__init__.py:172) is lost. Correction: if only Syntone crashes, its helper lives on with the key and releases the GPU itself (runpod/__main__.py:210-231), after which Release again succeeds. The dead end needs the helper gone too (Mac crashed or off); the GPU's own stop time bounds the cost.

### D1 · On a full disk the rest of the batch is made, paid for and lost

`src/syntone/runner.py:498` · medium · confirmed

- **What goes wrong:** A batch of five runs on a rented GPU and the music folder's disk has less free space than one track needs (about 50 MB). The copy of track 2 fails with OSError, which RunPodGpu.copy (src/syntone/gpu/runpod/__init__.py:159) turns into GpuFailed. The runner retries once at once, marks the track failed and goes on to make track 3. Tracks 3, 4 and 5 are each made for about a minute of GPU time and lost the same way, because a track that is not copied is gone with the rental. The small database writes still fit, so nothing ends the session. Not checked by running: if the disk is so full that SQLite cannot write either, set_track raises and the session ends as failed instead.
- **The way out:** Tell a failure of the local disk from a failure of the GPU or the connection, for example with an exception of its own for the OSError branch. On a local failure do not make the next track: end the session, or wait and copy again, since the track stays on the GPU until it is copied.
- **The check:** A break of the connection is already Unreachable (src/syntone/gpu/runpod/remote.py:61), so the OSError branch at src/syntone/gpu/runpod/__init__.py:159 is the local write alone and becomes GpuFailed. _make_track (src/syntone/runner.py:494-500) tries once more, marks the track failed, and the loop at runner.py:398 makes the next track; nothing in src/ asks for free space, and the only test of a failed copy (tests/test_runner_trouble.py:271) is a lost connection. Not run. Limits: the loss is about a minute of GPU per track, so cents, and it needs a disk with less than one track free on which SQLite can still write.

### F2 · When a track cannot be written to the disk, the paid GPU goes on making the next ones

`src/syntone/runner.py:498` · medium · confirmed

- **What goes wrong:** The disk has a few MB left and nine tracks are ordered. The database can still be written, but a FLAC of 5 minutes does not fit. copy turns the OSError into GpuFailed, as for a broken connection. The runner tries once more, marks the track failed and has the next one made. All nine are made and lost, up to the spend limit, and the reason shows only in the summary at the end. The same happens when library/ is gone or may not be written.
- **The way out:** Give a failure of the local disk an error of its own and end the session at once with that reason. Check the free space before renting.
- **The check:** copy turns OSError into GpuFailed (runpod/__init__.py:159); runner.py:493-500 retries once, stores the failure and returns, so the loop at :398 makes the next track; nothing in src checks free space. The reason shows only in Summary, though the row says 'failed' at once. The missing library/ variant mostly does not hold: open_library makes it again at each request of an open page.

### M6 · The server takes any limit, and a typo is what a sleeping Mac then spends

`src/syntone/server/make.py:26` · low · confirmed

- **What goes wrong:** The operator types `25` into the limit instead of `0.25`. The field has a least value and no greatest one, and `Dollars` on the server has ge=0.05 and no upper bound. The confirmation does say "limit $25.00". Pressed anyway, the stop time becomes 87 hours at $0.28. A normal session still costs $0.09, but the cases of findings 1 and 3 then cost $25: the limit is exactly what is lost when nobody releases.
- **The way out:** Give `limit` a greatest value on the server, a few dollars, and the same in web/src/make/numbers.ts.
- **The check:** `Dollars` is `Field(ge=0.05, allow_inf_nan=False)` with no `le` (src/syntone/server/make.py:26); `amount()` and `AmountField` have a least value only (web/src/make/numbers.ts:13-16, AmountField.tsx:22); the database checks only `spend_limit > 0` (database.py:101); `money.stop_time` has no cap, so $25 at $0.28 gives 315,551 s, about 87.7 hours. The confirmation dialog shows the figure (Confirm.tsx:98, 149) and is the only guard.

### C1 · A busy database ends a paid session in the maker thread

`src/syntone/runner.py:480` · medium · confirmed

- **What goes wrong:** A GPU is rented and track 2 of 5 is being made. The maker writes a step or a track state (sessions.next_step, set_track, add_failure in _make_track; the same in _report at line 463). Another writer holds the database for more than 5 seconds (PATIENCE, database.py:161): a stalled disk, a paused process. SQLite raises 'database is locked'. Nothing in _make_track catches it; _make catches it as BaseException (line 405) and ends the session as failed. The keeper releases the GPU, the track on the GPU that was not copied is lost, and the rest of the batch is 'not made': the start-up was paid for nothing and the batch has to be rented again. The keeper (_until_done) and the measurer (_try_to) retry a busy database, and _rent survives it after its first try; only the maker, while the GPU costs money, does not. I found nothing in this repo that holds the write lock that long in normal use, so the trigger is rare.
- **The way out:** In the maker, write steps and track states through a helper that tries again for a bounded time on SQLITE_BUSY only (a full disk should still end the session). Or let these writes fail softly, since _sort_tracks already rebuilds the track states from the files at the end.
- **The check:** The path is as told. In src/syntone/runner.py `_make_track` writes `next_step` and `set_track` at lines 480, 481, 491, 492 (and 499, 500, 502) on the maker's own connection, opened with a 5-second busy timeout (src/syntone/database.py:161 PATIENCE, :173 `sqlite3.connect(..., timeout=PATIENCE)`); nothing there catches `sqlite3.OperationalError`, so `_make` ends the session as failed at :405 with `_sentence(wrong)`, and `_report` does the same at :468. The keeper then releases; a track made and not yet copied has no file, so `_sort_tracks` (:370) marks it failed and the rest not made. `_rent` re-raises only on the first try (:423-426), `_until_done` and `_try_to` retry, as the finding says. Two things to weigh: (1) this is the tested behaviour for a write that fails: `test_the_database_cannot_be_written_for_a_while` (tests/test_runner_trouble.py:441) expects ending `failed` for `set_rented`, `next_step` and `set_track`, with a full disk as its model, and no test tells a busy database from a full one; (2) the trigger is unproven, as the reviewer says: every write transaction of the server (session.py, library.py:237 and :324, the latter with one file unlink inside) and of the Mac app (`writing` in mac/Sources/SyntoneKit/Library/LibraryFile.swift) holds a few statements only, so it takes a writer stalled inside its transaction for over 5 seconds. Not checked: SQLite's own busy handling for single statements in WAL mode (not in this repo), and nothing was run.

### D2 · A track that fails to measure once is lost for good, and its audio stays without a row

`src/syntone/runner.py:532` · medium · confirmed

- **What goes wrong:** A track is copied and whole in library/. measure() or library.add() raises anything that is not sqlite3.OperationalError: a MemoryError on a busy Mac, an OSError because the disk was away for a moment, a fault in librosa or numba. The handler sets the session track to failed and returns. Nothing measures it again: _sort_tracks and _measure_rest only look at queued, making, copying and measuring. The file library/<id>.flac stays for ever with no row, neither app can play it, and the paid track can only be made again for money. Not checked: how often measure raises in practice; the path itself is certain.
- **The way out:** Keep the state measuring for errors that can pass and try again at the next start, as is done for a busy database. Mark failed only when the audio itself cannot be read, and remove the file then or keep a way to measure a failed track again.
- **The check:** src/syntone/runner.py:532-536 marks the track failed for any Exception except sqlite3.OperationalError (MemoryError is an Exception) and removes no file. _sort_tracks and _measure_rest read only queued, making, copying and measuring; measure_track (src/syntone/measure.py:44) has no caller in src/ and needs a row; nothing in src/ lists library/. One example is weak: with the disk away, set_track on the same disk raises too, _try_to catches it and the track stays measuring. How often measure raises for whole audio cannot be told by reading.

### M3 · A closed lid in the middle of a session spends the whole limit, and Make does not say so

`src/syntone/gpu/runpod/__main__.py:290` · medium · confirmed

- **What goes wrong:** Nine tracks run with a limit of $0.25. The operator closes the MacBook after the third. `caffeinate -i` only keeps the Mac from sleeping by itself; its own docstring says a closed lid still does. Server and helper sleep. The GPU waits for orders until its own stop time, 39 minutes, and $0.25 is spent for three tracks. On waking the limit's alarm fires and the stopped pod is deleted. docs/gpu.md:112 has the sentence, but nothing in the server reacts to the sleep, and no word of it is in web/src/make (checked with grep).
- **The way out:** Say it on Make while the state is `running`, such as "Keep the lid open until the GPU is released." Later: release when macOS announces the sleep; the Mac app already hears that notice and could ask the server to stop.
- **The check:** `caffeinate -i -w` is all that keeps the Mac awake (gpu/runpod/__main__.py:286-292, docstring says a closed lid still sleeps); grep finds nothing in src/syntone that hears a sleep or wake; image/runner.py serves forever with no idle end, so the pod runs to boot.py's stop; grep finds no `lid`, `sleep` or `awake` in web/src/make; mac/Sources/SyntoneKit/Sleep.swift hears `willSleepNotification` but contacts no server. docs/gpu.md:112 has the sentence. $0.25 is the upper bound: with a 5-minute start it is about $0.21, and a lid opened before the stop time may let the session simply go on, since `_wait` counts silence with `time.monotonic()`.

### F3 · A request that RunPod refuses is shown as "All GPUs are taken now", for ever

`src/syntone/gpu/runpod/__main__.py:203` · medium · confirmed

- **What goes wrong:** RunPod answers the request for a GPU with HTTP 400 for a reason that is not stock. gpunit makes Unplaceable of every 400 and exits with "no capacity", the helper says NoStock, and Make says "All GPUs up to $0.30 an hour are taken now" and tries every 30 seconds without an end, even when the price list says they are free. docs/gpu.md knows this, but the page does not say it: the reason is only in .gpunit/log. Which cases RunPod answers with 400 was not checked.
- **The way out:** Keep the text of Unplaceable in provider.create. When it is not about capacity, or the offers say the GPU is in stock, send it along and show it as why_none.
- **The check:** gpunit/runpod.py:164 raises Unplaceable on any 400; lifecycle.py:480 and :100 only log it and refuse with NO_CAPACITY; the helper says NoStock, runner._rent sets why_none None and retries without end, and Running.tsx:192 shows 'are taken now'. docs/gpu.md states it too. Which non-stock reasons RunPod really answers with 400 cannot be told from the code.

### F9 · A session whose end cannot be written says "Measuring what was copied" for ever

`src/syntone/runner.py:551` · medium · confirmed

- **What goes wrong:** The GPU is released, then the disk is full or the database cannot be written. _until_done tries _sort_tracks or _measure_rest every 5 seconds without an end and tells only the log. The session is never over. While the page can still read the news, it shows "Measuring what was copied." with no reason, no button and no summary, and no new session can start. It goes on once there is room, but nothing tells the operator to make room.
- **The way out:** Keep the last reason that a write failed in the run and send it with the session: "The tracks are copied, but cannot be written to the library: the disk is full. Trying again."
- **The check:** runner.py:551-557 repeats without an end and _try_to only logs. known() tells released while over stays false (test_a_release_that_cannot_be_written_yet_is_told shows that state), so Running.tsx:152 says 'Measuring what was copied.' without a button, and Sessions.begin refuses a new session while ended_at is empty.

### T1 · The time limits of a rental (15, 10 and 5 minutes) have no test

`src/syntone/gpu/runpod/__init__.py:56` · medium · confirmed

- **What goes wrong:** RENTING, MAKING and COPYING end a rental whose GPU answers but never gets done. No test shrinks them or expects one of their three messages; only SILENCE, ANSWERING, RELEASING and the like are shrunk. If a change breaks the end of `_wait` or of the copy loop, and a GPU says "loading" or "making" for ever, all tests stay green. The rental then costs money until its spend limit stops it.
- **The way out:** Shrink the three constants in tests, as is done for SILENCE. Add a fake GPU that loads for ever, one that makes for ever, and one that sends a track in a slow trickle.
- **The check:** _wait and copy in src/syntone/gpu/runpod/__init__.py are the only users of the three limits; no test patches them or matches their messages. The fake runner (tests/synth_runner.py) can answer late, break or take a minute, but never loads or makes for ever. The spend-limit alarm (runner.py:459) is a separate net and still ends the rental.

### T5 · The sleep-proof clock of the spend limit has no test

`src/syntone/clock.py:10` · medium · confirmed

- **What goes wrong:** The clock is chosen so that it goes on while the Mac sleeps, and `at` looks at it each second for the same reason. All four tests in tests/test_clock.py would pass with `time.monotonic()` and with one long wait. After such a change, a Mac that slept in a session would show too low a cost, and its limit would act late. The GPU's own stop time still holds.
- **The way out:** Replace `time.clock_gettime` in a test, check which clock is asked for, and let it jump by an hour: `at` must call within about a second.
- **The check:** No test names clock_gettime, ALWAYS or BOOTTIME; all four tests in tests/test_clock.py hold also with time.monotonic() and with one long off.wait. The session's cost and limit alarm go by this clock (runner.py:230 and 459).

### T4 · Two tests of the money path allow very little time on a busy machine

`tests/test_runpod.py:323` · medium · plausible

- **What goes wrong:** The slow-RunPod test allows 1 s over its own waits, for starting a Python helper and for all HTTP calls, while pytest runs on every core. The next test (line 334) needs the helper to start and send its request within 4 s. If it does not, the answer is CannotRent and not the GpuFailed that is expected. Both then fail with nothing wrong, and a red money test that is often wrong is soon not believed.
- **The way out:** Check what was asked of the fake, and in which order, instead of seconds. Where a limit must stay, make it many times larger than the wait it is held against.
- **The check:** The limits exist and pytest runs with -n auto. The first is wider than told: the helper has about 1.1 s of ANSWERING left to start, and then the 1 s on top. In the second, a helper that has not sent its create call within 4 s does give CannotRent (_give_up in __main__.py). That a start takes so long here was not shown.

### O4 · SHORTEST rests on old times, so the 'lowest limit that works' can be too low for one track

`src/syntone/gpu/runpod/money.py:37` · low · confirmed

- **What goes wrong:** The comment counts 3 minutes for the models and 1 for a track. The times measured since are 6 minutes until the GPU is ready and 95 seconds to make and copy a 5-minute track, and the server ends 70 seconds early. At $0.69/h the server accepts $0.25 and names it as the lowest limit that works. The session then ends after about 393 seconds, and one track needs about 455. The page blocks this with its own sum (needed); a direct call of the API does not, and pays for a session without a track.
- **The way out:** Raise SHORTEST to what one track takes now, about 9 minutes, and correct the comment. Check the limits in docs/gpu.md and tests/test_runpod_money.py afterwards.
- **The check:** Recomputed from money.py and gpunit's constants: $0.25 at $0.69/h leaves 462 s, minus 70 s (runner.py:460) is 392 s, against 455 s for a 5-minute track. Neither make.py nor the runner checks the batch against the limit; the page does, through needed, so only a direct API call meets it. Also at $0.30/h the accepted $0.10 leaves 279 s, less than the 360 s set-up. Caveat on the fix: a 1-minute track (379 s) fits in the $0.25, so 9 minutes would refuse some working limits, and the ten-cents test in tests/test_runpod_money.py would have to change.

### O1 · The spec's formula for how long a limit lasts is wrong, and so is its example

`docs/design/spec.md:287` · medium · confirmed

- **What goes wrong:** The spec says limit_minutes = limit / price_per_hour × 60, so $0.25 at $0.19/h lasts 79 min (line 290). limitMinutes in web/src/make/estimate.ts also adds the disk price and takes off the 833 seconds kept for a slow start and stop: about 63 min. The head of estimate.ts says it follows the formula of the spec, section 6.4. Whoever puts the code right by the spec makes the page promise about 16 minutes that the GPU does not run.
- **The way out:** Write the real formula in the spec, limit / (price + disk) × 60 - kept / 60, and change the example to about 63 min.
- **The check:** limitMinutes in web/src/make/estimate.ts is limit/(price+beside)*60 - kept/60; src/syntone/gpu/runpod/prices.py:70 sends beside $0.00446 and kept 833 s, giving 63 min for $0.25 at $0.19/h. The spec's 79 min holds only with both at 0 (pretend GPU, and that case in estimate.test.ts). A test with real figures (39 min at $0.28) would catch a wrong 'correction' of the code, so the harm is a wrong document.

### O8 · The times in the GPU interface are older than the first rental

`src/syntone/gpu/__init__.py:115` · low · confirmed

- **What goes wrong:** rent says '5 as a rule' and make (line 126) says 'about 1 for a track of 5 minutes'. docs/gpu.md, pretend.py and estimate.ts have 6 minutes and 85 seconds. Whoever sets a wait or a limit from this interface sets it too short, as in finding 4.
- **The way out:** Write 6 minutes and about one and a half.
- **The check:** src/syntone/gpu/__init__.py says '5 as a rule' for rent and 'about 1' for make; pretend.py:43-45 and estimate.ts have 6 minutes and 85 s from the first rental. The upper bounds beside them (15 and 10 minutes) still hold, so a wait set by those is not too short.

### A8 · The runner and the real GPU count the same rental on two clocks

`src/syntone/gpu/choose.py:17` · low · confirmed

- **What goes wrong:** choose_gpu gives the session's Clock to the pretend GPU but not to RunPodGpu, which takes time.time, the time of day (src/syntone/gpu/runpod/__init__.py:92, :216, :261). The runner's alarm (src/syntone/runner.py:459) goes by a clock that nobody can set. If the Mac's time of day is set forward during a session by more than what is left of the rental, _still says 'The GPU has stopped itself: the limit is spent'. The session fails and the tracks still to be made are lost, though the GPU runs. How often this happens was not checked.
- **The way out:** Pass clock.now as `clock` to RunPodGpu in choose_gpu. Clock already goes on while the Mac sleeps.
- **The check:** choose_gpu passes no clock, so session.ends and _still go by time.time while the runner's alarm uses Clock.now; after a jump _still raises NotRented, which _make turns into a failed session. Tests miss it, for tests/on_the_clock.py:32 passes clock.now. Needs a jump forward larger than the rest of the rental (a time zone change does not do it), so very rare; the GPU is still released.

### O2 · Three places say that only the confirmation rents, but the no-stock button rents too

`web/src/session/api.ts:167` · medium · confirmed

- **What goes wrong:** The comments say 'Only the confirmation makes it' (api.ts:167) and 'The one place of the app where a GPU is rented' (web/src/make/Confirm.tsx:25). docs/design/spec.md:292 says 'Nothing is rented anywhere else in the app'. But NoStock in web/src/make/Running.tsx:181 calls startSession after one press, at a higher price and maybe a higher limit; the spec itself allows that on line 302. Whoever adds a check on renting to Confirm.tsx alone misses the dearer way to rent. docs/design/README.md:39 has the same rule without the exception.
- **The way out:** Name both places in the two comments, in spec line 292 and in the design README.
- **The check:** startSession has two callers: Confirm.tsx:66 and Running.tsx:181 (the NoStock button). Both comments and spec line 292 are untrue, and docs/design/README.md:39 lacks the exception. Spec line 302 states the exception itself, so the behaviour is intended and only the wording is stale.

### M4 · After a hard power-off right after the rent, Syntone says "released" without asking RunPod

`src/syntone/gpu/runpod/__init__.py:169` · low · confirmed

- **What goes wrong:** The Mac freezes and is switched off by its button, or panics, a few seconds after a GPU was asked for. gpunit's `pending` and `pod` files are written without a flush to the disk and can be missing after the restart. `release()` finds no file and no helper and returns at once, with no key and no network. The runner writes `released` and a final cost for a session whose row says `maybe_rented`. The pod runs to its own stop, inside the limit, and stays in the account, stopped, until the next rental finds it and fails for it. The same happens when `.gpunit` is deleted or the next start has another SYNTONE_FOLDER. Not checked: how long APFS keeps such files in memory; the window is seconds.
- **The way out:** In `recover`, when the newest session says a GPU may be rented and has no confirmed release, ask RunPod for the list of pods once, and write `released` only on an empty list.
- **The check:** Confirmed for what the code does: with no `pending` and no `pod`, `release()` returns at gpu/runpod/__init__.py:168-171 without key or network, and the keeper of `recover` then writes `released` (runner.py:318-323, 573-577) while leaving the row's `maybe_rented` as it was (runner.py:562-563). gpunit writes both files with no fsync (state.py:106, 213-215; provider.py:142; grep finds fsync only in syntone/files.py). Not provable by reading: whether macOS actually loses those files in a hard power-off within the few seconds; the deleted-`.gpunit` variant is certain, and docs/gpu.md:144-147 already documents that Syntone asks RunPod only when the music folder says something may be rented.

### M7 · `stopAt` and the lone helper's last try go by the Mac's time of day

`src/syntone/gpu/runpod/provider.py:64` · low · confirmed

- **What goes wrong:** The Mac's clock is an hour fast. `stopAt` is time.time() plus the start and the stop time, so RunPod is asked to stop an hour later than the limit pays for; that matters where `stopAt` is the one guard (finding 2). With a slow clock `stopAt` lies in the past: RunPod may refuse the create with a 400, which Make shows as "no GPU is free" without end, or stop the pod at once. The same clock decides when the lone helper stops trying (`turn.stops`, __main__.py:225): set forward, it makes one last try and leaves early. The session's own alarm is safe: it uses the clock that goes on in sleep. Not checked: what RunPod answers to a `stopAt` in the past.
- **The way out:** Before the create, compare the Mac's time with the `Date` header of the answer that brought the prices, and refuse to rent when they differ by more than a minute or two.
- **The check:** `stopAt` is `log.utc(STARTING + ceiling_s)` and `turn.stops` is `time.time()` plus the same (gpu/runpod/provider.py:64-65; gpunit log.py:24-26 uses `time.time()`), the lone helper compares `time.time()` with it (__main__.py:225), and money.py:13 itself says "the time of this computer". Narrower than told: a constant clock error does not affect the lone helper (both ends use the same clock), only a jump during the rental does; and `stopAt` lies in the past only when the Mac is slow by more than STARTING plus the stop time (about 51 minutes at $0.25). What RunPod does with a late or past `stopAt` was not checked, and it matters only where `stopAt` is the sole guard (finding 2).

### M2 · A Mac asleep or off while the image is pulled leaves only `stopAt`, which was never seen to work

`src/syntone/gpu/runpod/provider.py:64` · medium · confirmed

- **What goes wrong:** A GPU is asked for, and the lid is closed or the battery dies during the five minutes of starting. The pull hangs, or takes more than 12 minutes. boot.py has not run, so no stop time counts. gpunit's 10 minutes are counted with time.monotonic(), which stands still while a Mac sleeps (clock.py:8 says so), so nobody gives the GPU back. The one guard left is the field `stopAt`; docs/gpu.md:204 says RunPod accepts it and nobody saw it stop a GPU. If it does not, the GPU costs $0.28 an hour until the Mac wakes or `make start` runs again: the one case the limit does not bound. The same hole is open when boot.py refuses before it arms the stop: the container restarts with no stop time. Not checked: what RunPod does with `stopAt`; no request was sent.
- **The way out:** Try it once on a real rental with a low limit: Wi-Fi off right after starting begins, and watch whether RunPod stops the pod at `stopAt`. Until then, add to docs/gpu.md a guard that needs no code: a small RunPod balance with automatic top-up off.
- **The check:** The code and document facts hold: boot.py (gpunit v0.12.4, read from the local gpunit repo with git show) arms its stop only once it runs (lines 259-261) and `check` returns before that (251-256); gpunit's wait uses `time.monotonic()` in a process that must be awake (lifecycle.py:44, 536-542); `stopAt` is added to the create (gpu/runpod/provider.py:64, 145-148); docs/gpu.md:204-205 and gpu/runpod/money.py:14 say it was not seen to work and is not covered. The money loss is conditional on three things at once: a Mac asleep or off, a pull longer than STARTING (743 s; the measured one took 308), and a `stopAt` that RunPod does not carry out. The last could not be checked by reading; no request was sent.

### M5 · A GPU that stopped itself is deleted only by the next `make start`, and two documents disagree on what it costs until then

`docs/gpu.md:121` · low · plausible

- **What goes wrong:** The Mac was off while a GPU ran, or the lone helper gave up at the stop time (gpu/runpod/__main__.py:229). The pod is stopped, not deleted: boot.py only ever stops. The operator uses only the Mac app for three weeks and never runs `make start`. docs/gpu.md says "A stopped GPU costs nothing more" and money.py:39 says a stopped one's disk is not billed. gpunit's own rule says the opposite: "A stopped pod bills storage, not GPU, until the next gpunit down". If gpunit is right, 30 GB are billed for those weeks. Not checked: which is true for the `disk` field of this API.
- **The way out:** Settle it once: leave a pod stopped for an hour and read `gpunit spend`. If it bills, say so in docs/gpu.md, and let the lone helper go on at its 5 minute pause until the delete is confirmed.
- **The check:** The disagreement is real: gpu/runpod/money.py:39-40 and docs/gpu.md:121 say a stopped GPU costs nothing, while gpunit's docs/usage.md:362 at v0.12.4 says "A stopped pod bills storage, not GPU, until the next `gpunit down`". The path is as told: boot.py only stops (lines 109-126), the lone helper leaves after a last try past `turn.stops` (__main__.py:225-230), and only `recover` at a start (server/process.py:50) or Release again asks for a delete; the Mac app has no GPU code. Missing: what RunPod actually bills for the `disk` of a stopped pod, which no code here can say and which I did not query.

## Done when

- `make check` is green.
- Each finding below has a test that failed before its repair, or a line in the report that says why it has none or why it was refused.
- `tests/test_gpu_page.py` holds `docs/gpu.md` to the new numbers.
- **By the operator,** on the rentals of iteration 9 that are broken on purpose: Wi-Fi off right after *starting* begins, and see whether RunPod stops the GPU at its stop time (M2); leave a GPU stopped for an hour and read what it cost (M5).
