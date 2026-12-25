# Iteration 7 — Mac sound · settled 2026-12-25

**Everything the Mac app does without its looks: read the library, choose the next track, play it with the pulse, save a
like.** It ends with a plain test window to listen in.

- **Where:** the MacBook, in `mac/`, with Xcode installed. **Needs on `main`:** 1 to 6. **After it:** 8.
- **Rules it follows:** `spec.md` sections 2 and 7; `docs/library.md` (iteration 1); `docs/pulse.md` and its test numbers
  (iteration 2).

## The shape

```
syntone.db ─▶ library ─▶ shuffle ─▶ player ─▶ pulse ─▶ speakers
     ▲           ▲                    ▲
     │           └ new tracks, likes  └ media keys, headphones, sleep
     └── like, not for me, selection, pulse strength
```

## What is made

| | what | why |
|---|---|---|
| 1 | the library in Swift, straight from the database | the Mac app needs no server |
| 2 | selection with its label and counts, shuffle, history, nearest selection | the same rules as on the web |
| 3 | the player: 4 s and 1 s fades, equal loudness, volume | the same feel as on the web |
| 4 | the pulse on every beat, in four strengths | the point of Syntone |
| 5 | the session clock, with its 30-minute rule | the same as on the web |
| 6 | the maths of the drawn background | iteration 8 only draws it |
| 7 | media keys and Control Centre, headphones, sleep, new tracks while it is open | the decisions below |
| 8 | the test window: the track, transport, like, the pulse | the pulse is judged by ear before 8 is built on it |

## Decisions

| | decision | by |
|---|---|---|
| D1 | it ends with a plain test window | operator |
| D2 | the keyboard's media keys, the headphones' buttons and Control Centre work | operator |
| D3 | it pauses when headphones are unplugged or the Mac sleeps, and stays paused | operator |
| D4 | new tracks and likes from the web app turn up while it is open | operator |
| D5 | macOS 27 and newer only | agent |
| D6 | signed on the MacBook for one person; no App Store, no sandbox | agent |
| D7 | its checks are `make check-mac`, run on the MacBook before the merge; GitHub checks only the rest | agent |
| D8 | it writes only likes, *not for me*, the selection and the pulse strength; with an unknown database version it says so and writes nothing | agent |
| D9 | Swift Package Manager, Swift Testing, `swift format`; AVAudioEngine | agent |
| D10 | a track is read from disk while it plays, not decoded whole | agent |

## Facts

- The MacBook is an M1 Pro with 16 GB on macOS 27.0.1. Its command line tools alone do not build SwiftUI.
- One decoded 5-minute track is about 115 MB in memory.
- `docs/design/background/backdrop.test-vector.json` holds the expected numbers for three tracks; the Swift port uses
  wrapping arithmetic (`&*`), as `spec.md` section 7 says.

## Done when

- In a recorded test the pulse passes the same test numbers as the web app.
- The background gives the numbers of the design's test file.
- A like set in either app shows up in the other within 5 seconds.
- It plays for an hour while the Mac is busy, with no dropouts and steady memory.
- With another database version it says so and writes nothing.
- **By the operator:** the three tracks are heard, and the pulse feels right.

## Open

Nothing.
