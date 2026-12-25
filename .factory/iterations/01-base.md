# Iteration 1 — Base · settled 2026-12-25

**What every later iteration builds on: the database and the music folder, the Python core, an empty web app with its
shared parts, the GPU interface, and one command that checks everything.** Nothing plays yet.

Syntone is one person's replacement for a focus-music subscription. A web app plays and makes tracks, a SwiftUI Mac
app only plays, and both use one library on the same Mac. Tracks play with a fast volume pulse locked to their beat.

- **Where:** a cloud session. **Needs on `main`:** 0. **After it:** 2, 3, 4.

## The shape

```
~/Music/syntone/
├── library/       only music: <id>.flac
└── syntone.db     tracks, beats, likes, names, moods, presets, last selection and pulse
        ▲
        ├── Python server: creates it, upgrades it, writes everything
        └── Mac app: reads it; writes only likes, not for me, selection, pulse
```

## What is made

| | what | why |
|---|---|---|
| 1 | the database: its tables, a schema version, upgrades in order; the layout written down in `docs/library.md` | the Mac app is written against that page |
| 2 | a small sample library: the database as SQL text, the tracks synthesised by a script | Python and Swift are tested on the same data |
| 3 | the Python core: read and write the library; measure tempo, beats and loudness | carried over from the prototype, where it works |
| 4 | the two-word names of iteration 0, given to every new and imported track; never one already taken | tracks are named as in the design ("Slow Lantern") |
| 5 | an import command: the prototype's tracks into the new database | something real to listen to in iteration 2 |
| 6 | the local server and the web app: the top bar and three empty pages, Listen, Library, Make | 2, 3 and 5 each fill their own page |
| 7 | the shared web parts on one sample page, on the design's tokens | built once; 2 and 3 run at the same time |
| 8 | the GPU interface, with a minimal pretend GPU behind it | 3 and 4 are built apart and still fit |
| 9 | `make check` grown from Python to the web: tests, lint, format and types; the same command on GitHub | the harness needs one clear green or red |

**The shared parts** (design frame 16): quiet chip, filter chip, pulse control, like, not for me with its two steps,
play and previous and next, volume, selection control, the three buttons, field, count, session pill, NEW tag, key cap.

**The tables**

| table | holds | written by |
|---|---|---|
| `meta` | the schema version | server |
| `categories`, `moods` | name and hue; name and order, calm to driving | server |
| `tracks` | id, name, category, mood, preset, prompt, seed, model, asked tempo and length, made at; measured: length, sample rate, loudness, tempo, first beat, every beat, beat fit | server |
| `verdicts` | per track: liked, not for me and when, heard, my own name for it | both; the name by the server only |
| `presets` | name, prompt, category, mood, tempo, length | server |
| `player` | one row: the last selection and the pulse strength | both |

**The GPU interface** has five actions: price and stock · rent · make a track · copy it back · release. A release counts
only when the provider confirms it.

## Already on `main`

- `docs/design/`: the design; its `README.md` says what overrules it.
- `.factory/seed/`: the prototype's code to carry over, its presets, and the JSON files of its three tracks. Read-only
  reference; iteration 9 deletes it.
- From iteration 0: the Python project, `make check` for Python, the GitHub workflow, and the two-word names.

## Decisions

| | decision | by |
|---|---|---|
| D1 | the music folder holds only music; everything the apps know is in one SQLite database beside it | operator |
| D2 | the operator's verdicts are kept apart from a track's measured facts, so measuring never touches them | operator |
| D3 | the two apps share the last selection and pulse at launch, not live | operator |
| D4 | the shared web parts are built here, on a sample page | operator |
| D5 | a new track names itself with two words; it can be renamed | operator |
| D6 | the three existing tracks move over: electronic is Steady, classical and cinematic are Calm | operator |
| D7 | only the server changes the tables; the Mac app checks the version and says so when it does not match | agent |
| D8 | *not for me* only marks the track; the file does not move | agent |
| D9 | a rename is stored with the verdicts; the given name stays in `tracks` | agent |
| D10 | the GPU interface and its five actions | agent |
| D11 | track ids stay as in the prototype (`20261221-192507-electronic`); the background is drawn from them | agent |
| D12 | the import reads the prototype's JSON files and leaves them and the audio as they are | agent |
| D13 | FastAPI on `127.0.0.1:8787`; Vite, React, TypeScript; ruff, ty, pytest; ESLint, Prettier, Vitest, Playwright | agent |
| D14 | browser tests use the installed Chrome, not a downloaded one | agent |
| D15 | the session table for GPU rentals is added by iteration 3 | agent |

## Facts

- The prototype loses a like set while a track is measured: the analysis rewrites the track's JSON whole
  (`fm/analyse.py`, `analyse`).
- The three tracks' JSON have `tags`, no category and no mood; their titles are dates.
- A `.flac` is 24-bit, 48 kHz, 5 minutes, about 60 MB. No audio enters git.
- A cloud session is Ubuntu on x86_64 with uv, Node 22 and Chrome at `/usr/bin/google-chrome`.
- The design's order of authority: `spec.md`, then the HTML frames, then `tokens/`.

## Done when

- `make check` is green in a cloud session, on GitHub and on the MacBook.
- One command starts the app, and the top bar and the three pages are there.
- The sample page matches frame 16 of the design.
- After the import the three tracks have a name, a category and a mood, and the audio files are unchanged byte for byte.
- A like set while a track is being measured is still there afterwards.
- The working name `focus_music` appears nowhere outside `.factory/`.

## Open

Nothing.
