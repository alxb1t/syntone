# Iteration 19 — For every reader · from the review of 2026-12-31

**The keyboard and VoiceOver reach nearly everything. In some places the focus was lost, a question was never read out, or a
state was only drawn. Now those are repaired in both apps.**

- **Where:** the MacBook, in `web/src/` and `mac/Sources/SyntoneViews/`. **Needs on `main`:** 15.

## What is made

| | what | why | findings |
|---|---|---|---|
| 1 | the dialog that rents keeps the focus after *Pay up to* | it dropped it | Y1 |
| 2 | "Remove?" is announced, and lasts long enough to be heard | 4 seconds, never read out | Y2 |
| 3 | status messages are read when their text comes | they were mounted together with their text | Y3 |
| 4 | both apps answer Increase Contrast | neither did | Y4 |
| 5 | on Listen the focus has a place when the last track goes; after Back the place takes it | it was lost | Y5, Y7 |
| 6 | the focus ring is not dimmed with an idle button | it was | Y6 |
| 7 | the state of a session's step is said, not only drawn; each place has its own page title | a reader could not tell them apart | Y8, Y9 |
| 8 | the pulse can be changed in the Mac app without the keys 1 to 4 | VoiceOver and the mouse had no way | Y10 |

## The findings

From the review of `main` at `c4fecd4`, each read twice: a reviewer found it, and a second reader tried to disprove it. The second reader's words are the check; where they correct the first, they count.

### Y1 · The dialog that rents drops the focus after "Pay up to"

`web/src/make/Confirm.tsx:127` · medium · confirmed

- **What goes wrong:** No GPU up to the highest price is free, a dearer one is. A keyboard or VoiceOver user presses `Pay up to $0.69 an hour, with a limit of $0.30`. That raises both amounts and removes the button that has the focus. The focus falls to the body, and nothing is said although GPU, price, limit and the name of `Rent now` have changed. The same loss comes while the server is asked: `Back` and `Rent now` are both disabled at once (lines 145 and 148), with no status that it is renting.
- **The way out:** After `change`, move the focus as BatchSummary does at line 113 (flushSync, then focus `Back`), and say the new amounts in a status that is always mounted. Use `aria-disabled` while asking, as `Ask` does, with a status "Renting".
- **The check:** After the press freeButDearer(offers, new price) is undefined, so the block with the focused button unmounts; unlike BatchSummary.tsx:110-113 nothing moves the focus, and `Changed` stays silent because it looks up the same new price in the opened offers. Both buttons are disabled while asking, and the comment at Confirm.tsx:72 says this loses the focus. That second loss lasts only as long as the request: a refusal focuses Back, a success is caught by useKeptFocus. confirm.spec.ts has no test of `Pay up to`.

### Y2 · The question "Remove?" lasts 4 seconds and is never announced

`web/src/parts/useTwoSteps.ts:29` · medium · confirmed

- **What goes wrong:** A VoiceOver user presses `Not for me` or `Delete file`. Only the name of the button changes to `Remove?`; no live region and no announcement says it, on the web or on the Mac (mac/Sources/SyntoneKit/TwoSteps.swift:10, mac/Sources/SyntoneViews/Verdicts.swift:58). Whoever does not hear it, or needs more than 4 seconds, finds the question gone, and the next press asks again instead of removing. Not checked: whether a given VoiceOver version reads a changed name by itself.
- **The way out:** Announce the question in a live region on the web and with AccessibilityNotification.Announcement on the Mac. Keep it armed while the focus stays on the button, or much longer.
- **The check:** useTwoSteps.ts:29 and TwoSteps.swift:8 end the question after 4 s whatever has the focus, and the next press arms again. verdicts.tsx:71 and Verdicts.swift:58 change only the name; the Mac app's only announcement is Notice.swift:60. The 4 s are a design rule (spec.md:140), so changing them needs the operator's decision. Not checked: whether VoiceOver reads the changed name by itself.

### Y3 · Status messages are mounted together with their text

`web/src/make/BatchSummary.tsx:106` · medium · plausible

- **What goes wrong:** The user lowers the spend limit until it is too low. `<p role="status">` comes into the page with its text already in it, and screen readers often say nothing for a status that is new. The user hears no reason why `Review and rent` is disabled. The same holds in Confirm.tsx:123 and 142, NewPrompt.tsx:152, Running.tsx:187 and player/NoLibrary.tsx:13.
- **The way out:** Keep one empty status element mounted in each of these places and change only its text.
- **The check:** The code is as told in all six places: the status is mounted with its text, and the always-mounted status at BatchSummary.tsx:130 keeps saying `Nothing is rented yet.` when the limit is too low. Whether the screen reader stays silent for a new status cannot be told by reading; a try with VoiceOver is missing.

### Y4 · Neither app answers Increase Contrast

`mac/Sources/SyntoneViews/Tokens.swift:34` · medium · confirmed

- **What goes wrong:** Increase Contrast is on in macOS. All colours of the Mac app are fixed and nothing reads `colorSchemeContrast`; the web has no `prefers-contrast` rule. Control edges on the drawn background stay at 16 % of text-1, about 1.5:1 on bg0. Picker cells keep the `line` edge, 1.4:1 on bg1, and empty cells keep their text at 62 %, about 3.1:1.
- **The way out:** With the setting on, use stronger edges for glassLine, line and line2, solid fills instead of glass, and less dimming: one switch in the tokens of each app.
- **The check:** No colorSchemeContrast, other reading of the setting, or prefers-contrast exists in mac/ or web/; Tokens.swift has fixed colours only. Recomputed: glassLine on bg0 1.52:1, line on bg1 1.42:1, empty cells (Picker.swift:158, Picker.module.css:100) 3.14:1. Not checked: whether macOS makes ultraThinMaterial more solid by itself. The spec does not promise this setting.

### Y5 · On Listen the focus is lost when the last track goes, and nothing says why

`web/src/listen/Listen.tsx:37` · medium · confirmed

- **What goes wrong:** The user removes the last track of a selection with `Not for me`. The button goes with the track, the focus falls to the body, and "Nothing in Calm" is not announced. Pressing one of the offers does it again: the offers go, and the new track is not said. Tab does go on from the right place (states.spec.ts), so this hits screen reader users. The Mac app has no announcement for this state either (PlayerView.swift:62).
- **The way out:** Use `useKeptFocus` on Listen and give its headings `tabIndex={-1}`. On the Mac, post an announcement when `NoTrack` appears.
- **The check:** Listen.tsx:37 swaps the whole track block, verdicts included, for NoTrack. Listen has no useKeptFocus, NoTrack.tsx:18 has no tabIndex or live region, and choosing an offer unmounts the offers the same way. states.spec.ts covers only that Tab goes on from there. NoTrack.swift posts no announcement; where VoiceOver's cursor lands on the Mac was not checked.

### Y7 · After Back, the place that is meant to get the focus cannot take it

`web/src/shell/usePlaceFocus.ts:20` · low · confirmed

- **What goes wrong:** The focus is on a button of Make, and the user goes Back to Listen or Library. The hook focuses `main h1`. On Listen that heading has no `tabIndex`, so `focus()` does nothing; Library with tracks has no `h1` at all. The focus stays on the body, and nothing says that the place has changed.
- **The way out:** Give each place one `h1` with `tabIndex={-1}`, on Library a hidden one if need be, or focus `main` when there is none.
- **The check:** usePlaceFocus.ts:20 is the only thing that moves the focus on a change of place. The h1 in listen/TrackName.tsx:39, listen/NoTrack.tsx:18 and player/NoLibrary.tsx:22 have no tabIndex, so focus() does nothing; Library.tsx renders no h1 when there are tracks, and useRowFocus acts only on a row that was left.

### Y6 · The focus ring is dimmed with an idle button

`web/src/audition/Audition.tsx:230` · medium · confirmed

- **What goes wrong:** A keyboard user judges the last new track with Enter on `Like`, or presses `Undo` until nothing is left. The button keeps the focus with `aria-disabled`, and `opacity: 0.4` (parts/control.module.css:32) dims its outline too. The ring falls from 8.6:1 to about 2.4:1 on the panel, under the 3:1 it needs. `Ask` buttons (`Stop now`, `Give up`) have the same while they wait. `.round` and `.step` have a rule against this; the others do not.
- **The way out:** Move that rule (full opacity on focus, dimmed children) into `.control`, so that it holds for all. Text that stands directly in the button needs a dimmed colour or a span.
- **The check:** control.module.css:34 dims the whole button with the outline of base.css:44; .large (Audition.module.css:170) and Button have no counter-rule as round.module.css:15 and Count.module.css:22 do. audition.spec.ts:244 proves Like and Undo keep the focus while aria-disabled. Recomputed ring on bg-1: 8.64:1 falls to 2.44:1. Web only: the Mac draws its ring outside the dimming.

### Y8 · The state of a session's step is only drawn

`web/src/make/Running.tsx:61` · low · confirmed

- **What goes wrong:** A screen reader user reads the list of steps. The sign is `aria-hidden`, and `data-state` is for CSS only. "Now" and "failed" are told; done, to come, cut short and left out are not. A step that was left out and one that is still to come read the same, and a step that was cut short reads as one that is done.
- **The way out:** Add the state as visually hidden text to each step.
- **The check:** Running.tsx:59-68 gives the state only as data-state, an aria-hidden sign, and aria-current for `now`. In steps.ts `to come` and `left out` both have an empty `beside`, and `cut short` has the same clock(seconds) as `done`; only `failed` is a word.

### Y9 · Every place has the same page title

`web/index.html:8` · low · confirmed

- **What goes wrong:** The title is always `Syntone`; nothing in web/src sets it. A screen reader, the list of tabs and the browser's history cannot tell Listen, Library, Make and Audition apart, and a change of place is not announced.
- **The way out:** Render a `<title>` in each page, such as `Library – syntone`.
- **The check:** web/index.html:8 is the only title; nothing in web/src renders <title> or sets document.title. web/browser/media-keys.spec.ts:109 expects exactly `Syntone` on /library, so that test must change with the fix. Each place does have a named main, which softens it.

### Y10 · On the Mac the pulse can only be changed by the keys 1 to 4

`mac/Sources/SyntoneViews/TrackName.swift:110` · low · confirmed

- **What goes wrong:** A user of VoiceOver, Voice Control or a switch reads `Pulse low`, which is plain text without an action. Nothing on it says that keys change it, and nothing announces the new strength after a key. Without a keyboard it cannot be changed in this app. That there is no visible control is a decision of the design (spec.md, 5.1); that there is no accessible one is not said there.
- **The way out:** Keep the look, and add `accessibilityAdjustableAction` with a label, a value and a hint to that chip. Announce the strength when a key changes it.
- **The check:** TrackName.swift:110 is a Chip, a plain Text; the views call setPulse only from Keys.swift:82, and mac/Sources has no adjustable action, hint, menu command or announcement for it. spec.md:168 decides there is no pulse control and names the keys or the web app, so the web app remains a way without those keys.

## Decisions

| | decision | by |
|---|---|---|
| D1 | the pulse in the Mac app is reached through the chip that names it, with no new control in the window: the design has none | agent |
| D2 | Increase Contrast uses the tokens with the higher contrast that the spec already names, and no new colours | agent |

## Done when

- `make check` is green, and `make check-mac`.
- Each finding below has a test that failed before its repair, or a line in the report that says why it has none or why it was refused.
- `make mac-pictures` shows each changed state, and `make mac-cost` is within its limits.
