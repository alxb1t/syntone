# syntone — build spec

One library, two surfaces: a SwiftUI Mac app that only listens, and a local web app that listens and is the studio. This file describes every screen, its states, its keys and the tokens. Frame names below match the files in `html/`:

| Frame name in this spec | File (in `html/` as .html) |
|---|---|
| Mac · Playing | `01-mac-playing` |
| Mac · Paused | `02-mac-paused` |
| Mac · Picker | `03-mac-picker` |
| Mac · Nothing matches | `04-mac-nothing-matches` |
| Mac · Empty library | `05-mac-empty-library` |
| Mac · Menu-bar popover | `06-mac-menu-bar-popover` |
| Web · Listen | `07-web-listen` |
| Web · Library | `08-web-library` |
| Web · Make · Choosing | `09-web-make-choosing` |
| Web · Make · Confirmation | `10-web-make-confirmation` |
| Web · Make · Session running | `11-web-make-session-running` |
| Web · Make · No stock | `12-web-make-no-stock` |
| Web · Make · Failed | `13-web-make-failed` |
| Web · Make · Audition | `14-web-make-audition` |
| System · Tokens | `15-system-tokens` |
| System · Components and states | `16-system-components` |
| System · Background rule | `17-system-background-rule` |

Token values live in `tokens/` (CSS, JSON, Swift). The background rule's reference code and test vector live in `background/`.

Sample data on the canvas (track names, presets, the GPU model "RTX A4000 · 16 GB", clock times) is illustrative. The prices and durations are the real figures from the brief.

---

## 1. Ground rules

- Text on screen is a state, a name or a number. No onboarding, no marketing copy, no tooltips that explain the product.
- The accent means "this is on": the liked heart, the selected pulse step, the selected picker cell, the focus ring, a running session, a NEW tag. It has no decorative use.
- Only two things are set in big type: the session clock and the session's cost.
- Icons only for transport and verdicts. Every other control is a word.
- Nothing on the Mac app animates to get attention. The only motion is the background (section 7) and 1.2 s state fades.

## 2. Objects and derived rules

| Object | Fields | Notes |
|---|---|---|
| track | id, name, category, mood, tempo (bpm), length (s), liked (bool), made (date), state (`library` or `not_for_me`), isNew (bool) | id is stable and seeds the background |
| category | name, hue | 3 today, design for up to 8 |
| mood | name, order | 3 today, up to 5; order runs calm to driving |
| preset | name, prompt, category, mood, tempo | |
| session | state, startedAt, steps[], costSoFar, limit, gpu, pricePerHour, tracks[] | one at a time |

**Selection** = Favourites, or one category-or-any with one mood-or-any.

| Selection | Label |
|---|---|
| any category, any mood | `Everything` |
| a category, any mood | `Cinematic` |
| any category, a mood | `Calm` |
| both | `Cinematic · Calm` |
| favourites | `Favourites` |

**Playback** is endless. Within a selection, shuffle without repeats until every track has played, then reshuffle. Tracks cross-fade over 4 s; after a press it takes 1 s. Previous walks back through this sitting's history. The selection persists between launches and is shared by both surfaces.

**The pulse** follows the mood of the track that plays: Low for Calm, Medium for Steady, High for Driving. The pulse control and the keys 1 to 4 set it for that mood, so for all its tracks, on both surfaces, and it persists. Two tracks that cross-fade each keep their own.

**Session clock** counts the time audio has been playing this sitting, shown as `h:mm:ss`. It stops while paused. A sitting ends after 30 minutes without a sound, and the clock shows 0 then. On the Mac it ends when the app quits too; the web app's sitting is kept by the browser, also while the page is closed.

**Nearest selection** (used by "nothing matches"): keep the category and take the nearest mood in mood order that has tracks, the calmer one on a tie. If the category has none at all, offer the category-free mood. Always also offer the next wider selection (the category alone, or Everything).

**Not for me** moves the track to state `not_for_me`. The file stays on disk and can be brought back from the web Library. It acts at the press, before it is saved: the track is gone, and when it was the current one, it fades into the next in 1 s. If it cannot be saved, the track is in the library again, at its old place in the history: what plays now plays on, and Previous leads back to it. When there is no other by then, or none that can be played, it is the current one again and, if the music played at the press and nobody has pressed Pause since, plays again from its start, whatever else was pressed meanwhile. For that, others that could not be played are tried once more. A refusal starts no other track: when there is one that can be played, of another selection, come into the library since, or with its file there again, that one waits for Play, and the refused one is only gone back to. So it is in the web app too when the others could not be played because of the server. The notice (4.1) tells of it. When the library, read later, has the track as not for me all the same, since only the answer was lost or somebody else removed it, the track goes as if it had been saved, whatever was said of it since, and nothing is told any more. When by the time of the refusal the library has the track no more, it stays out, and nothing is told. Until the answer, no reading of the library brings the track back, and what is pressed of it in the list of those not for me waits for that answer. The verdict *not for me* of the audition is held to this in the music too: until its answer the music plays the track neither by chance nor by Previous, also once the page was left. After the answer the library counts, as it is read next: a track that was given another verdict elsewhere since is played as any other.

The order of the tracks, the selection and the session clock are in `docs/player.md` in full, with the numbers that both apps are tested with.

## 3. Tokens

Named once, used by both surfaces. In CSS they are custom properties on `:root`; in SwiftUI a `Color`/`Font` extension with the same names.

### Colour

| Token | Value | Use | Contrast on bg-0 |
|---|---|---|---|
| `bg-0` | `#14110F` | ground, window | |
| `bg-1` | `#1C1816` | panel, card, web player bar | |
| `bg-2` | `#272220` | control at rest, dialog | |
| `bg-3` | `#332D2A` | hover and pressed fill | |
| `line` | `#3A332F` | hairline, decorative only | 1.5 |
| `line-2` | `#736960` | control edge on bg-0 and bg-1 | 3.5 |
| `text-1` | `#F2ECE4` | primary | 16.0 |
| `text-2` | `#C9BFB4` | secondary | 10.4 |
| `text-3` | `#A1968B` | tertiary; never on the drawn background | 6.5 (4.7 on bg-3) |
| `accent` | `#F0A73C` | on, selected, focus | 9.2 |
| `accent-hi` | `#F7B95C` | accent, hover | 10.8 |
| `accent-lo` | `#D48F2A` | accent, pressed | 7.0 |
| `accent-wash` | `rgba(240,167,60,.16)` | selected fill; accent text on it holds 4.8 or better | |
| `on-accent` | `#1A1410` | text on accent | 8.9 on accent |
| `danger` | `#F08A7A` | failed, remove, stop | 7.7 |
| `ok` | `#9CC9A0` | released, done | 10.1 |
| `glass` | `rgba(20,17,15,.5)` + 20 px blur | controls on the drawn background; `.ultraThinMaterial`, dark, on the Mac | |
| `glass-line` | `rgba(242,236,228,.16)` | edge of glass controls | |

State is never carried by hue alone: selected adds a fill and weight 600; session states differ by shape (hollow ring, filled dot, tick) and wording.

**More contrast.** When the reader asks for it, by Increase Contrast in macOS or `prefers-contrast: more` in a browser, a token gives way to one that is named above and has more contrast. No colour is new, and it is one switch in the tokens of each app:

| Token | With more contrast | Contrast then |
|---|---|---|
| `glass` | `bg-0`, solid, with no blur | text on it as on the ground |
| `glass-line` | `text-3` | 6.5 on bg-0 |
| `line` | `line-2` | 3.5 on bg-0, 3.3 on bg-1 |
| `line-2` | `text-3` | 6.5 on bg-0, 6.1 on bg-1 |

The edge of the play button becomes `text-3` too. What is disabled loses half as much: it keeps 70% of its opacity, not 40%, and the number of an empty picker cell 81%, not 62%; on the web 83%, since 81% makes 4.44 : 1 on `bg-1`, and 83% 4.6.

Each row starts from the values at rest, and no row follows on another: what was `line` has the value `#736960` of `line-2`, not that of `text-3`. All other tokens stay, and so does the background itself.

### Type

Family: SF Pro on the Mac (`.system`). In CSS: `-apple-system, "SF Pro Text", Inter, system-ui, sans-serif`. Mono (wordmark, cost figures, timings): `ui-monospace, "SF Mono", "JetBrains Mono", Menlo, monospace`. All numbers use tabular figures.

| Token | Size/line | Weight | Use |
|---|---|---|---|
| `clock` | 88/88, tracking −2% | 200 | session clock. Web Listen: `clamp(88px, 11vw, 152px)`. At 10 h or more on the Mac: 76 |
| `figure-l` | 64/64 mono, −3% | 300 | session clock and cost on the running screen |
| `figure` | 44/48 mono, −2% | 300 | batch estimate, confirmation |
| `title` | 22/28, −1% | 600 | track name, state headline |
| `control` | 15/20 | 600 | selection control, buttons |
| `body` | 14/22 | 400 | nav, step list, notices |
| `body-s` | 13/20 | 400 | table cells, prompts |
| `label` | 12/16 | 500 | chips, pulse steps, captions under figures |
| `caption` | 11/14, caps, +6% | 500 | section labels (web only) |

### Space, radius, size

- Space, 4-point base: `s-1` 4, `s-2` 8, `s-3` 12, `s-4` 16, `s-5` 24, `s-6` 32, `s-7` 48, `s-8` 64. Mac window padding is `s-5`.
- Radius: `r-1` 6 small controls, `r-2` 8 segments and picker cells, `r-3` 10 buttons and cards, `r-4` 16 panels and dialogs, `r-pill` 999 chips and pills.
- Control heights: chip 24, small button 28, field and pulse control 32, button and verdict 44, previous/next 48, play 72 (48 in the web player bar).

## 4. Components and states

Frame: **System · Components and states**.

One rule set for every control:

| State | Change from rest |
|---|---|
| hover | fill steps up one surface (transparent or `bg-2` to `bg-3`; play 12% to 18% white); `text-2` becomes `text-1`; primary becomes `accent-hi` |
| pressed | hover fill, scale 0.96, primary becomes `accent-lo` |
| focused | 2 px `accent` outline, 2 px offset; keyboard focus only. Never dimmed, also around a disabled control that keeps the focus |
| disabled | 40% opacity, no pointer events; 70% with more contrast (section 3) |
| on / selected | `accent-wash` fill, `accent` text and edge, weight 600 |

| Component | Notes |
|---|---|
| Chip, quiet | 24 high, `r-pill`, `line` edge, `text-2`. Not interactive (category, mood, tempo); the pulse chip of the Mac app is a control (5.1) |
| Chip, filter | 28 high, `line-2` edge; on = selected |
| Pulse control | four steps `Off · Low · Medium · High`, 32 high, one always on. `role=group`, each step `aria-pressed` |
| Like | 44 circle, heart outline; on = filled heart in `accent` |
| Not for me | 44 circle, x-in-circle. Two steps: first press arms it (pill reading `Remove?` in `danger`), second press removes. How long the question stands: see *Two steps* below. On the Mac there is no key for it |
| Play / pause | 72 circle, 12% white fill, icon `text-1`. Never accent |
| Previous, next | 48, no fill at rest |
| Volume | speaker icon + slider, `text-2` |
| Selection control | 44 high, label + track count + chevron; opens the picker |
| Button, primary | 44, `accent` fill, `on-accent` text. One per screen at most |
| Button, secondary | 44, `line-2` edge. Danger variant: `danger` edge and text (`Stop now`) |
| Button, small word | 28, `line-2` edge (`Rename`, `Bring back`, `Edit for this run`) |
| Field | 32, `bg-0` fill, `line-2` edge. Only the text area of a preset's card has an edited look: 6.4, Choosing |
| Count | `−  n  +`, 1 to 5 |
| Session state pill | see 6.1 |
| NEW tag | 20 high, `accent` fill |
| Key cap | 22, mono; audition only |

**Two steps.** Not for me, and on the web also `Delete file` and the removal of a card in Make, ask before they do it. How the question was asked says how long it stands:

- **Pressed with the mouse**: 4 s.
- **Pressed by keyboard (Tab to it, then Space or Return) or by a screen reader**: no time limit. It stands while the focus stays on the button, and the focus leaving it ends it.

In both cases Esc, a click anywhere else, or another track in its place ends it, and nothing is removed. In both cases the question is read out: from a live region on the web, as an accessibility announcement on the Mac.

SF Symbols: `play.fill`, `pause.fill`, `backward.end.fill`, `forward.end.fill`, `heart`, `heart.fill`, `xmark.circle`, `speaker.wave.2`, `chevron.down`, `checkmark`. The web uses stroke equivalents of the same shapes.

### 4.1 The notice

No frame has it. What went wrong with the music, in both apps, is one text in one place, in full sentences, in this order and with a space between them:

| | Sentence | When | Until |
|---|---|---|---|
| 1 | `None of these tracks can be played.` | the music stopped because no track could be played; 2 is left out then | the next Play, or a track that can be played is the current one, also while paused: another one, or the same after all. Without a track to play it is not said: 5.3, 5.4 |
| 2 | `Glass grid cannot be played.` | as soon as a track is passed over, so before the next one plays; also when it was to be the next one and the current one plays on | `OK`, the track can be played after all (it was read and decoded, also as the next one), or it is no longer in the library |
| 3 | `The last choice was not saved.` | the selection, or the pulse of a mood | `OK`, or a choice is saved that was made after this was told; one that was still on its way then does not count. The same selection chosen once more is saved once more |
| 4 | `Glass grid was not saved.` | a like, *not for me*, or another change of that track | `OK`, something else is said of that track, its refused *not for me* was saved after all (section 2), or it is neither in the library nor in the list of those not for me any more |

- **Several tracks** in 2 and 4: the first one is named. `Glass grid and another track cannot be played.` `Glass grid and 3 other tracks cannot be played.` So too `… were not saved.`
- **Web**: when the server does not answer, or answers that its library is in trouble, no track is at fault and none is named. If the music stops by that, 1 reads what is wrong: `Syntone does not answer.`, or the server's own sentence, such as `The music folder /x is not there. Connect its disk, or put the folder back.` It goes when the server answers again, and has its library. If the music stopped by the tracks alone, 1 stays as it is, whatever is wrong with the server. Only a track whose own audio is gone or cannot be decoded is named here: another failure of the server names none. So when a track is played from its row while nothing matches the selection, and the server fails, 1 is said although there is no track to play, until something else is pressed or the library changes.
- **Mac**: after 2 it says why the library cannot be used any more, if that is so, but while it is missing or cannot be read no track is at fault, and 2 is left out; after 3 and 4 it says why that was not saved. The same reason is given once.
- **Place**: on the Mac and on Listen between the selection control and the session clock; on Library and Make right above the player bar. During an audition the page itself says that its track cannot be played, or what is wrong with the server, and 1 is left out here.
- **Look**: `glass` with a `glass-line` edge, `r-3`, 12 and 10 padding; the text in `body`, `text-1`; at its right the small word button `OK`, which takes away all of 2, 3 and 4. Without one of these there is no `OK`. In the web app, when `OK` had the focus, the first control of that part of the page gets it: the selection control on Listen, Previous in the player bar.
- It is read aloud when it comes and when it changes.

## 5. The Mac app

One panel, 400 × 600 pt with round corners of 20, that opens under the app's item in the menu bar. It is all there is of the app: no other window, no Dock icon. The app in front stays in front. Closed, the audio continues.

The frames 01 to 06 are older: they have a window of 400 × 700 with a title bar and the pulse control, and a smaller popover beside it. Where they differ, this section goes before them.

### 5.1 Player

Top to bottom, 24 pt padding on each side:

1. **Selection control**, 44: label, track count (`4 tracks`), chevron. Opens the picker.
2. **Session clock**, centred in the free space: `clock`, caption `this sitting`.
3. **Track**: name (`title`), and at the right of its last line a quiet `list.bullet` button of 28 that opens the track list (5.7); quiet chips: category, mood, and the strength of the pulse (`Pulse low`). There is no pulse control: the mood sets it, and the keys 1 to 4 or the web app change it for that mood. The pulse chip is the way without those keys. At rest it looks as the chips beside it, and it answers the mouse as every control does. A click takes the next strength, and after High comes Off; its tooltip names the mood (`For all Calm tracks`). For VoiceOver it is a button named `Pulse` with the strength as its value, which can be pressed and stepped up and down; when a key sets the strength, VoiceOver is told (`Pulse high`). Tab passes it over: the keys 1 to 4 are its way by the keyboard.
4. **Verdicts**: Like at the left edge, Not for me at the right edge, so they cannot be confused.
5. **Transport**: previous, play/pause, next, centred, 28 apart.
6. **Volume**: icon + slider; at its right **Quit**, a quiet `power` icon of 28.

Opened again after it was quit, the app shows the last track, paused, and goes on where it stopped.

| State | What changes |
|---|---|
| playing | as above; background moving |
| paused | play icon; clock in `text-2`; caption `paused`; background frozen, saturation 25%, brightness 70%; all over 1.2 s |
| track change | name and chips cross-fade with the audio, over 4 s or after a press 1 s; background cross-fades over 4 s in both cases |
| liked | heart filled, `accent` |
| not for me, armed | see components |

### 5.2 Picker

Frame: **Mac · Picker**. A panel that drops from the selection control over the dimmed player (scrim: `bg-0` at 68%).

- **Favourites** row with its count: one tap.
- **A grid**: rows are `Any` plus each category; columns are `Any` plus each mood. Every cell is a button showing how many tracks that combination holds. One tap on a cell sets both category and mood. `Any × Any` is Everything.
- The current selection's cell is on. A cell with 0 is disabled.
- Choosing applies at once (cross-fade) and closes the picker. So any change is two taps: open, choose.
- Row height 48; with more than 5 categories it drops to 40 and the panel may cover the transport. Up to 9 rows × 6 columns fits the window.
- Keys while open: arrows move, Return chooses, Esc closes.

### 5.3 Nothing matches

Frame: **Mac · Nothing matches**. Reached when a saved selection has become empty or its last track was removed. The selection control shows the empty selection and `0 tracks`. In the track's place: `Nothing in <selection>` (`title`), `Nearest with tracks`, then the nearest selection as the primary button and the next wider one as a secondary button, each with its count. Transport disabled, clock at rest, background is rings only.

### 5.4 Empty library

Frame: **Mac · Empty library**. `No tracks yet` and one line: `Tracks are made in the web app.` Selection control and transport disabled, clock `0:00:00`.

**No library.** No frame has it. A folder without a library is not an empty one: no `syntone.db` is there, the file is empty, or the folder itself is gone. The app does not say `No tracks yet` then, but names the folder with its whole path: `There is no library in /Users/me/Music/syntone.` It looks for one all the same, and goes on when there is one. This counts above all when it has read a library before: its tracks are not lost, but the folder was moved or its disk is away. What plays then plays on to its end, with that sentence as the app's notice (4.1), and no other track follows; after it, the sentence is in the track's place. The Mac app does this from iteration 21 on; until then it shows the empty library.

### 5.5 Menu-bar item

Template glyph: the three bars of the app icon, 13 wide and 16 high, as high as the items of macOS. A click opens the panel, 6 under the menu bar, its middle under the item, but always whole on the screen. Closing it: a second click, a click anywhere else, Esc, Cmd-W. Opening the app opens it too, also when it runs already; a start at login does not.

### 5.6 Keys (Mac)

| Key | Action |
|---|---|
| `space` | play / pause |
| `→` | next |
| `←` | previous |
| `L` | like / unlike |
| `1` `2` `3` `4` | pulse Off, Low, Medium, High, for the mood of this track |
| `T` | opens the track list, and closes it |
| `Esc` | calls off what waits for an answer; else closes the panel |
| `Cmd-W`, `Cmd-Q` | close the panel; quit |

A letter or a digit counts as what the key types. Where it types no letter from A to Z and no digit, as `L` on a Cyrillic keyboard or `1` on a French one, it counts by its place: as what a US keyboard has there.

### 5.7 Track list

No frame has it. A panel that lies over the dimmed player, as the picker does: 16 from the edges of the window, and as high as its rows need, at most the whole window. The list button beside the track's name opens it, and so does `T`.

- **Heading**, 44: `Tracks · Cinematic · Calm`, the selection in the words of the selection control (`control`), and a quiet `xmark` button of 28 that closes it. Under it a hairline (`line`).
- **Rows**, 40 high and 4 apart: the tracks of the current selection, the newest first, as Library in the web app has them. The list has no filter: for all tracks, Everything is chosen in the picker.
- **A row**: a mark for the track that plays now (`play.fill`, and `pause.fill` while it is paused); the name (`body`, one line, cut at its end); the NEW tag if nothing was said of the track yet; the length (`5:00`, `body-s`, `text-2`); a filled heart in `accent` if it is liked. The row of the track that plays has its mark and its name in `accent`, weight 600.
- A click on a row plays that track at once, from its start, also when the player was paused, and closes the list. After it the others follow as ever: by chance, each once before any repeats, beginning with the one that was the next before. Previous leads back to the track before it. The row of the track that plays already only goes on with that, where it is.
- A track that cannot be played gives way to the one that was the next, and the notice names it: `Glass grid cannot be played.` (4.1).
- With more rows than fit, it scrolls; no scroll bar is drawn. When it opens, the track that plays is in view, in the middle, and has the keyboard's place.
- Keys while open: ↑ ↓ move, Tab moves too and goes from the last row to the first, Return chooses, Esc and `T` close. The other keys stay the player's, and the mark follows them.
- A click beside it closes it and presses nothing else. The list and the picker are never open at once: `T` closes the picker.
- It follows the library: a track that the web app removes leaves it, and the keyboard's place goes to the row that took its place; another name shows; when the last track of the selection goes, it closes.
- Without a track in the selection there is no list: where nothing matches and in an empty library there is no button, and `T` does nothing. While the last track of another selection still plays, the button is dimmed.
- Up to 8 rows leave the transport in view, dimmed as under the picker.

## 6. The web app

Desktop browser, fluid from 1024 up, content max-width 1200. Three places behind one top bar.

### 6.1 Shell

- **Top bar**, 56: wordmark; `Listen · Library · Make` (current: `text-1`, weight 600, 2 px `accent` underline); at the right the **session state pill**, visible from every place and linking to Make.

| Session state | Pill |
|---|---|
| idle | hollow grey ring · `GPU idle` · `nothing rented` |
| waiting for stock | hollow accent ring · `Waiting for a GPU` · `nothing rented` |
| running (starting to copying) | filled accent dot on `accent-wash` · `GPU running` · `6:14 · $0.02 of $0.25` |
| released | tick, `ok` · `GPU released` · `$0.04 spent`. Stays until the audition is finished, then idle |

The pill shows what the server last confirmed with the provider, polled every 2 s; it is never inferred from the UI. If a release cannot be confirmed, the pill turns `danger`, reads `Release not confirmed`, and Make shows a `danger` notice with that title (state not drawn), over the whole width, above the session or the presets. It says, each as a paragraph:

- `The provider has not confirmed that the GPU is released. It may still be rented and cost money.`
- the reason as the server gives it, when it is known, such as `The GPU is not released: RunPod gave no answer.`
- `Syntone tries again by itself, after longer and longer pauses. Release again tries now. Keep the lid open: while this computer sleeps, nothing is tried.` Once the limit is spent, in its place: `By now the GPU should have stopped itself, as its limit is spent. Syntone goes on trying to delete it, at least every 5 minutes. Release again tries now.`

Below them the button `Release again`, `secondary`; while the provider is asked it waits, and `Asking the provider.` is below it.

While the server tells nothing, the pill reads `GPU unknown`, with a dotted ring. With it stands `Syntone does not answer` when a question got no answer, and `the session cannot be read` when the server answered that something is wrong. What that is stands on Make, in the server's own sentence, such as `The music folder /x is not there. Connect its disk, or put the folder back.` After it comes `This is what it said last.` when older news are still shown. The audition says the same in its place. Listen and Library say it while they have no library to show yet, with `Trying again.` after it. All go on by themselves once the server answers again. A release that is not confirmed stays on the pill before all of this. The server tells it beside trouble with the library, too, so the pill and the notice with `Release again` are there also on a page that is opened only then.

- **The browser's tab** reads the place and the app, `Listen – Syntone`, and so for `Library`, `Make` and `Audition`, with the small drawing of the app's icon (`icon/icon-small.svg`).
- **Player bar**, 72, at the bottom of Library and Make: previous, play/pause (48), next; name and `category · mood`; the **place**: time, scrub bar and length, as in the audition, which move within the track; like, not for me; pulse control, whose tooltip names the mood that it sets (`For all Calm tracks`); volume. Below 1240 the pulse control gives way to the place. Listen has no bar because it is the player.
- **Media keys** and macOS's Control Centre play, pause, skip and move within the track of the player that was started last, this one or the Mac app.

**Without the key.** A browser sees the app only once it was opened by the link that the terminal says at each start, `Open Syntone: http://127.0.0.1:8787/?key=…`. Until then every address of the app shows one small page (state not drawn), without the top bar, a button or a script: on `bg-0`, in the middle and at most 480 wide, the wordmark; `This browser does not have the key` in `title`; and in 15/22, `text-2`: `The key is in a link, on the line Open Syntone: in the terminal where Syntone was started. Open that link once in this browser. Then every address of Syntone works here.` The link leads to the app without the key in the address. An address at `localhost` leads a browser without the key there to the same one at `127.0.0.1`, where the link lets it in. A page that was open while the key changed shows the next press as not done, where it shows any other failure. Where the reason stands with it, as for a preset, in the confirmation, and at `Stop now`, `Give up` and `Release again`, it is the server's sentence: `This browser does not have Syntone's key, or not any more. Open Syntone by the link in the terminal where it was started.`

The frames 07 and 08 are older than the place, and draw the player without it. During an audition the bar has none: a larger one is on the page.

### 6.2 Listen

Frame: **Web · Listen**. The Mac player's parts in the same order, in two columns over the same drawn background: left, selection control then clock; right, track name, chips, pulse, verdicts; bottom row, transport centred and volume right, and above it, over the whole width, the place, as in the player bar. The selection control opens the same picker grid as a popover.

### 6.3 Library

Frame: **Web · Library**.

- **Filters**: category chips (`Any category` + each), mood chips (`Any mood` + each), `Favourites` toggle; count of tracks shown at the right.
- **Table**, one row per track: play button, name and under it the preset it came from (`from Lantern hours`; none for a prompt of its own), category, mood, tempo, length, made, liked (heart toggle), then `Rename` and Not for me. Row height 48. The playing row has a `bg-1` fill, its name in `accent` and a pause icon.
- **A row whose track** could not be played, or whose last change could not be saved, says so beside the name, in `danger`: `Cannot be played`, `Not saved`. Each goes as in the notice (4.1).
- **Rename** turns the name into a field in place; Return saves, Esc cancels.
- **Not for me** here is the same two-step control.
- **Not for me list**: a collapsed disclosure under the table (`Not for me  6`). Open, it lists name, category, mood, date removed, and `Bring back`. A track is in it at the press, before that is saved.

### 6.4 Make

**Choosing.** Frame: **Web · Make · Choosing**. Left, the presets; right, the batch summary (sticky).

- A preset card: tick box + name; category, mood, tempo chips; the prompt in full; when ticked, a count (1 to 5) and `Edit for this run`.
- Editing turns the prompt into a text area with an `accent` edge, adds the chip `Edited for this run`, and shows `Back to the saved prompt` with the note `The saved preset is not changed.` The edit lasts for this batch only.
- **New prompt**: text area; category, mood, tempo (bpm), length (minutes, 1 to 10); count; optional `Save as a preset named …`; `Add to the batch`.
- **This batch** updates on every change: the estimate in `figure`, tracks per preset, set-up and making time, GPU, hourly price, and the editable **spend limit** (default $0.25, step $0.05) with what it means in minutes. Primary button `Review and rent`; under it `Nothing is rented yet.` If nothing is ticked, or the estimate is over the limit, the button is disabled and the summary says why. The server names the greatest limit, $5.00, and the greatest batch, 45 tracks; it refuses more, and so does the page: `The spend limit is at most $5.00.`, `A batch has at most 45 tracks: this one has 46.` The highest price of the confirmation has the same greatest value, and no button offers a price or a limit above it. A limit that is too low for the batch is told above the button, on `accent-wash`, with `Raise the limit to $0.35`, the next step of $0.05 that is enough. For the limit a batch counts as one track of 5 minutes at least, since the server takes none that is too low for that; the estimate is that of the real batch.

Estimate:

```
minutes  = 6 + Σ count × (length_seconds / 210 + length_seconds / 1800)
           // 6 min set-up; 85 s to make a 5-minute track and 10 s to copy it, as the first real rental took
cost     = minutes / 60 × price_per_hour, rounded up to the cent
limit_minutes = limit / (price_per_hour + beside_per_hour) × 60 − kept_seconds / 60
           // beside: what is billed beside the price, as the GPU's disk. kept: the time that the limit pays for
           // in case the start and the stop are slow. The server names both with each GPU:
           // $0.0045 and 833 s on a real one, nothing on the pretend one
```

6 five-minute tracks at $0.19/h: 16 min, $0.0493, shown as `$0.05`. A $0.25 limit is reached after 63 min on a real GPU and after 79 min on the pretend one, which the frames show.

**Confirmation.** Frame: **Web · Make · Confirmation**. A dialog over the dimmed page: `Rent a GPU and make 6 tracks`; the estimate and the limit side by side in `figure` (`$0.05` about, in about 16 min; `$0.25` limit, cannot be passed); GPU, price, and when it is released. Buttons: `Back`, and the primary `Rent now, about $0.05, limit $0.25`. When no GPU up to the highest price is free and a dearer one is, a notice says so, `No GPU up to this price is free now. The L4 is, at $0.69 an hour.`, and `Pay up to $0.69 an hour` raises the highest price; when the batch needs a higher limit there, it raises that too and says so (`…, with a limit of $0.35`). Then `Back` has the focus, and the new amounts are read out. Focus starts on `Back`; Esc is Back; Return does not rent unless the primary button has focus. While the server is asked both buttons are idle and keep the focus, and `Renting.` is read out. When the GPU or its price changes while the dialog is open, a line in `danger` says what it is now and what it was before. Nothing is rented anywhere else in the app, but for one button: `Rent the L4 now`, of a session that waits for a GPU (No stock, below).

**Session running.** Frame: **Web · Make · Session running**.

- **Steps**, in order, each with its duration: `waiting for a GPU`, `starting`, `loading the models`, `making track i of n`, `copying`, `done, GPU released`. Done = `ok` tick; current = filled `accent` dot with a wash halo, weight 600; to do = hollow ring, `text-3`. A screen reader gets the state in words: `done`, `now`, `to come`, `failed`, `cut short`, `left out`.
- **Figures**: session clock and cost so far in `figure-l`; the cost reads `$0.02 of $0.25` with a thin bar showing the share of the limit. Cost is rounded up to the cent.
- **Stop now** (danger secondary) with `Releases the GPU. Keeps what is already made.` One click, no confirmation: stopping is the safe direction.
- **The lid**: under the figures, in `body-s` and `text-2`, from the rent until the release is confirmed: `Keep the lid open until the GPU is released. While this computer sleeps, the GPU runs on until the limit is spent.` Syntone releases nothing while the computer sleeps, and a closed lid makes it sleep: this sentence is the guard. A screen reader reads it out as the GPU is rented.
- **Tracks**: one row per track of the batch. Queued rows show preset and position (`Glass grid · 2 of 3`); the row being made shows a progress bar; a landed row gets its name, `new`, and a play button.
- At the limit the session ends itself exactly like Stop now.
- After the release, in the place of Stop now: `Measuring what was copied.`, until each copied track is measured. If the end of the session cannot be written meanwhile, as on a full disk, a `danger` notice titled `The end cannot be written` stands under the figures in its place (state not drawn). It says the reason as the server gives it, such as `The GPU is released, but the end of the session cannot be written: database or disk is full. Syntone tries again by itself.`

**No stock.** Frame: **Web · Make · No stock**. The first step stays current. Notice on `accent-wash`: `Waiting for a free GPU`, then `All GPUs up to $0.30 an hour are taken now: RTX A4500, RTX A5000. Syntone takes the first that is free.`, then `Trying again every 30 seconds since 14:02. 7 tries so far. Nothing is rented and nothing is charged while waiting.` and `Give up`, which returns to Choosing with the batch intact. While a dearer GPU is free, `Rent the L4 now: about $0.15, limit $0.35` stands beside it: one press gives up the wait and rents that GPU for the same batch. The limit is the session's own, or the next step of $0.05 that the batch needs at that price. It is the one place beside the confirmation that rents, and the button says all that the confirmation would. Clock, `waiting for a free GPU`, shows the waiting time, cost `$0.00`. When the last try failed for another reason than stock, or perhaps did, the notice is titled `The last try failed`, and in the place of the GPUs that are taken it says the reason as the server gives it, such as `RunPod refused the request for the NVIDIA RTX A4500, which its prices call free: …` (state not drawn). Nothing else changes: it goes on trying until there is a GPU, or until `Give up`. A session whose first try fails for a reason that stays, as a balance that is too low, does not wait: it ends as failed, with that reason.

**Failed.** Frame: **Web · Make · Failed**. The failed step gets a `danger` cross; later steps still run so the list ends on `GPU released`. Notice with `danger` edge: `Failed on track 4 of 6`, then three facts: what failed, what was kept, and that the GPU is released, when, and the final cost. Buttons: `Audition 3 tracks` (primary) and `Make the missing 3` (back to Choosing with the missing tracks ticked). Failed and unmade rows are marked `failed` and `not made`. A track that is copied and could not be measured stays `measuring`, and the notice says so as what failed; it is not one of the missing, for the next start of Syntone measures it, and then the notice says it no more.

**Audition.** Frame: **Web · Make · Audition**. Opens when a session ends with at least one track.

- A row of cards, one per new track: name, category · mood, tempo · length, and either `NEW` or its verdict (`liked`, `kept`; a removed card dims and reads `not for me`). The current card has an `accent` edge.
- Below, the current track: play/pause, name, chips (including the preset it came from), a scrub bar, and the three verdicts as large buttons with their keys, plus `Undo` and `Next new`.
- A verdict moves on to the next new track, which starts 45 s in, past the intro. Not for me is a single step here; `Z` undoes the last verdict, and goes back to its track. When that was given another verdict since, as in the Mac app, it keeps that one: its card shows it, a line under the buttons says `Night harbour was liked since, so nothing was taken back. That Undo is used up.`, and the next `Z` undoes the verdict before, on another track.
- Header: `2 of 6 heard`, and the session's summary (`6 tracks made in 11:08 for $0.04. GPU released at 14:21.`). When none are new, the pill returns to idle and the page offers `Make more`.

### 6.5 Keys (web)

Global, when focus is not in a text field: the same as the Mac (`space`, `→`, `←`, `L`, `1`–`4`). Letters and digits count by their place as there (5.6), also in the audition.

| Audition key | Action |
|---|---|
| `N` | next new track |
| `L` | like |
| `K` | keep |
| `X` | not for me |
| `Z` | undo the last verdict |
| `space` | play / pause |

## 7. The background rule

Frame: **System · Background rule** (its tiles are drawn by this code). A slow, abstract picture, different for every track, coloured by its category. Deterministic: the same track id gives the same picture on both surfaces.

1. **Seed.** `seed = FNV-1a 32-bit` of the track id's UTF-16 code units; PRNG = `mulberry32(seed)`; `u(lo, hi)` is the next draw mapped to a range.
2. **Ground.** Fill with `bg-0`.
3. **Five fields**, drawn in order with plain alpha blending (never additive). For each, draw in this exact order:
   - centre x = `u(−10, 110)` % of width, y = `u(−5, 105)` % of height
   - diameter d = `u(0.7, 1.5) × m`, where m is the shorter side; height = d × `u(0.6, 1)`
   - rotation = `u(0, 180)`°
   - colour = `oklch(u(0.30, 0.42)  u(0.05, 0.11)  hue + u(−35, 35))`
   - alpha at centre = `u(0.6, 0.9)`, falling linearly to 0 at the ellipse edge
   - period x = `u(90, 180)` s, period y = `u(90, 180)` s, phase x = `u(0, 1)`, phase y = `u(0, 1)`
4. **Seven rings.** Circles centred on field 1's centre, diameters `(0.36 + 0.22 i) × m` for i = 0…6, 1 px stroke, `text-1` at 6%. Static.
5. **Scrim.** `bg-0` at 40% over everything.
6. **Motion.** Each field's centre oscillates ±6% of its own width on x and, independently, ±6% of its own height on y, ease-in-out, one way per period (a full cycle is two periods), starting at `phase × period`. Top speed stays under 3 pt/s in the Mac window. Motion is never tied to the beat or the pulse.
7. **States.** Paused: motion frozen, saturation 25%, brightness 70%, 1.2 s. Track change: 4 s cross-fade, however the next track came: also after a press, where the sound and the name take 1 s. Picker open: scrim 68%. No track (nothing matches, empty library): rings only, centred at 50% / 38%. Reduce Motion: no drift.
8. **Hue per category.** Electronic 200, Classical 25, Cinematic 285; the next five categories take 150, 330, 240, 110, 0. No category hue may sit within 55…95, which belongs to the accent.

**Readability.** The brightest pixel the rule can produce has luminance 0.089 before the scrim. After it, `text-1` holds 8.4 : 1, `text-2` 5.4 : 1 and `accent` 4.8 : 1 at worst, so those three are the only text colours allowed directly on the background (`text-3` would fall to 3.4). Controls sit on `glass`, which only raises contrast.

Reference implementation (web; port as-is to Swift with `&*` wrapping arithmetic, and convert OKLCH to display P3 or sRGB):

```js
function backdrop(id, hue, m) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); }
  let a = h >>> 0;
  const r = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const u = (lo, hi) => lo + (hi - lo) * r();
  const fields = [];
  for (let i = 0; i < 5; i++) {
    const x = u(-10, 110), y = u(-5, 105), d = u(0.7, 1.5) * m, k = u(0.6, 1), rot = u(0, 180);
    const L = u(0.30, 0.42), C = u(0.05, 0.11), H = hue + u(-35, 35), alpha = u(0.6, 0.9);
    const tx = u(90, 180), ty = u(90, 180), px = u(0, 1), py = u(0, 1);
    fields.push({ x, y, w: d, h: d * k, rot, L, C, H, alpha, tx, ty, px, py });
  }
  const rings = [0, 1, 2, 3, 4, 5, 6].map(i => (0.36 + 0.22 * i) * m);
  return { fields, rings, cx: fields[0].x, cy: fields[0].y };
}
```

In CSS each field is an absolutely positioned box with `radial-gradient(closest-side, oklch(L C H / alpha), oklch(L C H / 0))`, rotated on an inner element, and two alternating animations (x on `translate`, y on `transform`) with negative delays for the phases. The browser does not run these two, as it would draw the page at every refresh of the screen: a timer moves them on by the time that has passed, whenever the fastest field that the rule can give has gone half a pixel, 7 times a second in a window of 1360 × 1040. It runs only while the fields move and the page is seen. The Mac app draws it with Core Animation layers, which costs it nearly nothing: each field is a radial gradient in a layer of its own, and the rings and the scrim are layers too. It draws 2 frames a second while the fields only drift, and 10 while something fades: a change of track, pause, or the picker. While nothing moves or fades it draws only when there is something else to show, and while nobody sees the window nothing moves.

## 8. Accessibility

- All text meets WCAG AA (4.5 : 1) on its own surface; see the contrast column in section 3 and the readability bound in section 7.
- Every control is a real button, link or input with a name; icon buttons carry labels (`Like`, `Not for me`, `Previous`, `Play`, `Pause`, `Next`, `Volume`). Toggles expose pressed state.
- Focus is always visible (2 px `accent`, 2 px offset). The picker grid, the Mac app's track list and the audition are fully keyboard driven.
- The session pill is a live status region; failures are alerts. Why the GPU is unknown is read out with it, the clock and the cost are not.
- On the web each status is in the page before it has something to say, and takes no room while it has not: a screen reader often says nothing of one that comes with its words.
- **When a track or a place takes what had the focus with it**, the focus goes to what stands there now. On Listen that is the heading: `Nothing in <selection>` or `No tracks yet` when the last track of a selection goes, and the name of the track when an offer is pressed. In Library, for whoever is at the keyboard, it is the row that takes the place of the one that went, and after the last track of all the link *Make*. After Back it is the heading of the place. While a place has no heading, as Make before the first news of the server, it is the whole place. Library has one for that only, which is not seen; the page has the focus ring instead.
- On the Mac the same words are read out as an accessibility announcement: `Nothing in <selection>` or `No tracks yet` when it takes the place of a track, and the name of the track when an offer is pressed.
- Reduce Motion stops the background drift and replaces fades with cuts.
- More contrast, when it is asked for, gives edges that are seen, 3 : 1 also on the drawn background, and solid fills: section 3.

## 9. Not in it

No timer or Pomodoro, no sleep, relax or meditation modes, no lyrics or vocals, no playlists, no search, no sharing, no accounts, no mobile layout, no settings beyond pulse strength and volume. The picker grid, the filters and the hue table leave room for more categories (to 8) and moods (to 5), and for nothing else.

## 10. Decisions

The five points this design left open are settled in the plans of iterations 2, 3, 4 and 6 (`.factory/iterations/`).
