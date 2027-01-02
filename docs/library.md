# The library

One folder on one Mac, used by two apps at the same time: the Python server and the Mac app. This page is all that the
Mac app needs to know of it. `tests/test_library_page.py` keeps its tables and its SQL true.

```
~/Music/syntone/
├── library/       only music: <id>.flac, 48 kHz, 24 bit, stereo
├── syntone.db     everything else: SQLite, schema version **4**
└── .web-key       the server's: the key that lets a browser write. Only its owner can read it
```

The tracks are the rows of `tracks`, not the files in the folder: a file that no row names, such as one left there by the
prototype, means nothing.

| | the server | the Mac app |
|---|---|---|
| makes the folder and the tables | at its start, when there is no library | never |
| upgrades the tables | yes | never |
| `verdicts`: a like, *not for me*, `heard` | writes | writes |
| `verdicts`: `own_name` | writes | reads |
| `player` | writes | writes |
| all other tables, and the audio | writes | reads |

## Opening it

The server makes a library only when it starts: in its own folder, `~/Music/syntone`, which it makes too, or in one that
is there. After that it only opens what is there, as the Mac app does. A folder, a `library/` or a `syntone.db` that is
missing, and a file `syntone.db` that is empty, is an error that names it. Only at its start the server makes a
`library/` that is missing beside a `syntone.db`; when there are tracks it says that their audio is missing.

The Mac app opens `syntone.db` for reading and writing, but never creates it (`SQLITE_OPEN_READWRITE` without `CREATE`).
When there is no file, or it is empty, it shows an empty library; from iteration 21 on it says instead that there is no
library in this folder, and names it (`docs/design/spec.md`, 5.4).

- **The version.** `SELECT schema_version FROM meta` gives one number. When it is not the one the app was written for, the
  app says so and writes nothing. The server can upgrade the file while the app is open, so the app reads the version
  again in the transaction of each write.
- **On each connection:** `PRAGMA foreign_keys = ON` and `PRAGMA busy_timeout = 5000`.
- **The write-ahead log** is on, and the file keeps that by itself: `syntone.db-wal` and `syntone.db-shm` beside it belong
  to it. The server keeps one connection open from the first page on, so the two stay there until it ends. While a page is
  open, it moves what anybody wrote into `syntone.db`, once for each change, as it comes to know of it. While a transaction
  that began before the change still reads, that waits; else a copy of that file alone lacks the last few seconds at most.
  Nobody who reads or writes waits for a reader; a write waits for another write, up to the 5 seconds. So a write is
  short: a transaction (`BEGIN IMMEDIATE`) holds nothing but its statements, never a sound, a file or a question.
- **What the other app wrote** shows in the next read. `PRAGMA data_version` changes when another connection wrote,
  and once more when the server has moved that into `syntone.db`. Both apps look every 2 seconds whether there is
  something to read, so it shows in the other one within 5.

## Forms

| | |
|---|---|
| a time | text, UTC, to the second: `2026-12-21T17:25:07Z`. As text they sort by time |
| a length, a beat | seconds from the start of the audio, as a real number |
| a tempo | beats a minute |
| yes or no | 1 or 0 |
| a track's id | when and as what it was made: `20261221-192507-electronic`; the time in it is the one that the clocks showed there, and a track of a batch has its place in it at the end: `20261225-141907-electronic-3`. Digits, small letters and `-` only. It never changes, names the file, and is the seed of the drawn background. It is only a name: when a track was made, and which one is newer, is in `made_at` |
| beats | a JSON array of numbers, rising: `[0.2064, 0.8785, 1.3782]`; `[]` when none was found |

## The tables

A `?` after the type: the column can be empty (`NULL`).

### `meta`

One row.

| column | type | holds |
|---|---|---|
| `schema_version` | integer | see *Opening it* |

### `categories`

| column | type | holds |
|---|---|---|
| `name` | text | Electronic, Classical, Cinematic |
| `hue` | integer | the hue of the drawn background, in degrees (OKLCH) |
| `position` | integer | their order on screen |

### `moods`

| column | type | holds |
|---|---|---|
| `name` | text | Calm, Steady, Driving |
| `position` | integer | their order, from calm to driving |
| `pulse` | text | how strong the tracks of this mood pulse: `Off`, `Low`, `Medium` or `High` |

A new library has Calm at `Low`, Steady at `Medium` and Driving at `High`. Either app changes the strength for the mood of
the track that plays, and it counts for every track of that mood, in both apps.

### `tracks`

What was asked for and what was measured in the audio, also for the tracks of the prototype. The columns from `length` on
are the measured ones: the server measures a track once, before it writes its row. Only `category` and `mood` change after
that: the web app's Library can put them right.

A track that is *not for me* can be deleted in the web app's Library, for good: its row here and its row in `verdicts`
go together, and then its audio. When the server ends between the two, or cannot remove the audio, that is a file that
no row names, and the log has its path in the second case. No other track is ever deleted. One of the prototype's comes
back when its folder is imported again. Of files in `library/rejected/`, where the prototype's folder was this one, none
is removed.

| column | type | holds |
|---|---|---|
| `id` | text | see *Forms* |
| `name` | text | the two words it was given; no two tracks have the same. On screen, `own_name` goes first |
| `category` | text | one of `categories` |
| `mood` | text | one of `moods` |
| `preset` | text? | the name of the preset it was made from, which may be gone by now; empty for a prompt of its own |
| `prompt` | text | what the model was told |
| `seed` | integer | the model's seed; the given name comes from it |
| `model` | text | what made it |
| `asked_tempo` | real | the tempo asked for |
| `asked_length` | real | the length asked for |
| `made_at` | text | when it was made; of a track of a session, when its making began |
| `length` | real? | the length of the audio. Empty: the track is not measured, and is not played. The server writes none like that |
| `sample_rate` | integer? | in Hz; empty until measured |
| `loudness` | real? | integrated loudness in LUFS; empty for silence too |
| `tempo` | real? | the tempo found; empty when no beat was found |
| `first_beat` | real? | the first beat of a straight grid at `tempo`. It can differ from the first of `beats`, and lie a hair before 0 |
| `beats` | text? | every beat found. The pulse follows these, not the grid; the gaps are uneven. A beat without a clear attack lies evenly between those that have one, or where it was heard when that is far off; empty until measured |
| `beat_fit` | real? | how far the beats lie from the grid, in milliseconds (RMS) |

### `verdicts`

What the listener said. **A track that nothing was said of has no row here**, which means the same as a row of
zeros and empty columns.

| column | type | holds |
|---|---|---|
| `track` | text | the `id` of the track |
| `liked` | integer | 1: it is one of the Favourites |
| `not_for_me_at` | text? | since when it is *not for me*; empty: it is in the library. The file does not move, and stays until the track is deleted |
| `heard` | integer | 1: it was judged, by a like, a *not for me*, or a *keep* in the audition. 0: it is NEW. Listening does not count, and taking a verdict back leaves it at 1; only *Undo* in the audition makes a track NEW again that was NEW before, and only while it has the verdict that is taken back. One that it was given since, in either app, stays |
| `own_name` | text? | the name given by hand, shown in place of `tracks.name`; two tracks may have the same |

### `presets`

A new library has nine, one for each category and mood. They are saved and removed on Make, never changed.

| column | type | holds |
|---|---|---|
| `name` | text | its name |
| `prompt` | text | what the model is told |
| `category` | text | one of `categories` |
| `mood` | text | one of `moods` |
| `tempo` | real | the tempo to ask for |
| `length` | real | the length to ask for |

### `player`

One row, always there. Each app reads it when it starts, and writes it when it changes; what the other app plays
meanwhile does not follow.

| column | type | holds |
|---|---|---|
| `id` | integer | 1 |
| `favourites` | integer | 1: the selection is Favourites; `category` and `mood` are empty then |
| `category` | text? | one of `categories`; empty: any |
| `mood` | text? | one of `moods`; empty: any |

So 0 with both empty is *Everything*, which a new library starts with.

### `sessions`

Each time a GPU was rented, or was to be, to make a batch of tracks. This table and the two after it are the server's own:
the Mac app needs none of them.

| column | type | holds |
|---|---|---|
| `id` | integer | rising: the newest session has the highest |
| `spend_limit` | real | what it may cost at most, in dollars |
| `highest_price` | real | what its GPU may cost at most, in dollars an hour |
| `started_at` | text | when it was confirmed |
| `state` | text | what the provider last confirmed: `waiting` for a GPU, `running`, `released`, or `unconfirmed`: a release was asked for and may not have happened |
| `tries` | integer | how often it tried in vain to rent a GPU, as none was free as a rule |
| `maybe_rented` | integer | 1: a GPU was asked for, and it was not said that none was rented. With an empty `gpu` it is not known whether one was |
| `gpu` | text? | the GPU that was rented; empty, as are the next three, when none was |
| `price` | real? | what it costs, in dollars an hour |
| `model` | text? | what makes the tracks on it |
| `rented_at` | real? | since when it costs money, in seconds since the session began, as in `session_steps` |
| `ending` | text? | how it ended: `done`, `stopped`, `limit`, `failed`, `quit` or `given up`. Empty while it makes tracks |
| `why` | text? | what failed, as a sentence; also when only one track did and the session went on |
| `released_at` | text? | when the release was confirmed |
| `ended_at` | text? | when all was over: the GPU released, and each track that was copied measured, or left for the next start to measure |
| `seen` | integer | 1: its summary was left |

### `session_tracks`

Each track of the batch, with all that was asked for: what was not made can be asked for again.

| column | type | holds |
|---|---|---|
| `session` | integer | the `id` of the session |
| `number` | integer | its place in the batch, from 1 |
| `preset` | text? | as in `tracks` |
| `prompt` | text | what the model is told |
| `category` | text | one of `categories` |
| `mood` | text | one of `moods` |
| `tempo` | real | the tempo asked for |
| `length` | real | the length asked for |
| `seed` | integer | the model's seed |
| `state` | text | `queued`, `making`, `copying`, `measuring`, `made`, `failed` or `not made`. Once it is `made` it is in `tracks`, until it is deleted there; it is `made` then too, also when its session was not told that yet: the delete writes it here in the same transaction. One that stays `measuring` after its session is over has its audio, and no row in `tracks`: measuring it went wrong, and each start of the server tries again |
| `track` | text? | its `id` in `tracks` and the name of its file, known since its making began |

### `session_steps`

The session's steps, one after the other. Making and copying are two steps for each track.

| column | type | holds |
|---|---|---|
| `session` | integer | the `id` of the session |
| `number` | integer | their order, from 1 |
| `name` | text | `waiting`, `starting`, `loading`, `making`, `copying` or `releasing` |
| `track` | integer? | the `number` of the track that is made or copied; empty for the other steps |
| `started` | real | in seconds since the session began. In practice mode these pass quicker than real ones |
| `ended` | real? | the same; empty while it goes on |

The session costs its `price` from `rented_at` until its last step ended.

## What the Mac app reads and writes

The tracks to play:

```sql
SELECT id, coalesce(own_name, name) AS name, category, mood, coalesce(liked, 0) AS liked,
       coalesce(heard, 0) AS heard, length, loudness
FROM tracks LEFT JOIN verdicts ON verdicts.track = tracks.id
WHERE not_for_me_at IS NULL AND length IS NOT NULL
```

The beats are not in that list. The app reads it again after every write of the server, and needs the beats of a track
only when that track is to play:

The beats of one track:

```sql
SELECT beats FROM tracks WHERE id = :track
```

The table does not hold `beats` to a list of numbers. Where it is none, the Mac app leaves out that one track, says so,
and plays the others.

A verdict makes the track's row when there is none, and else changes only its own columns:

Like:

```sql
INSERT INTO verdicts (track, liked, heard) VALUES (:track, 1, 1)
ON CONFLICT (track) DO UPDATE SET liked = 1, heard = 1
```

Take the like back:

```sql
UPDATE verdicts SET liked = 0 WHERE track = :track
```

Not for me:

```sql
INSERT INTO verdicts (track, not_for_me_at, heard)
VALUES (:track, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), 1)
ON CONFLICT (track) DO UPDATE SET not_for_me_at = excluded.not_for_me_at, heard = 1
```

The selection:

```sql
UPDATE player SET favourites = :favourites, category = :category, mood = :mood
```

The pulse of a mood:

```sql
UPDATE moods SET pulse = :pulse WHERE name = :mood
```

A like and a *not for me* on a track that the server has deleted meanwhile fail on the foreign key. *Take the like back*
does not fail: it changes no row (`sqlite3_changes()` is 0). In both cases the track may be gone: read the tracks again.

## A library to test with

`make sample` makes a whole music folder in `sample/`: `syntone.db`, a few short synthesised tracks in `library/`, and
`library.sql`, the database as SQL text. Only the text is in git; a change to the tables or to `src/syntone/sample.py`
needs `make sample` again. To make another one: `uv run syntone sample <folder>`.

`library.sql` loads into an empty database by itself, tables and version included. It does not switch the write-ahead log
on; `syntone.db` has it. The tracks have a kick on every beat, and cover the cases: liked, kept, *not for me*, NEW, an own
name, uneven beats, a first beat after 5 s, no beat at all. Classical and Steady is one of the selections with no track.

## The tracks of the prototype

They move in with

```sh
uv run syntone import <folder>
```

The folder is the one with their `.flac` and `.json` files. The command copies the audio, measures its tempo, beats and loudness
anew, and changes no file of the prototype. It can be run again: a track that is there already is left alone. A track whose
audio or JSON cannot be used is left out, and it says why. They go into `~/Music/syntone`, or where `SYNTONE_FOLDER` says.
The library has to be there: `make start` makes it.
