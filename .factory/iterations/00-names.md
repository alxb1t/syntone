# Iteration 0 — Names · settled 2026-12-25

**The harness's trial run on something small and real: the Python project with its checks, and the two-word names every
track gets.**

- **Where:** a cloud session. **Needs on `main`:** nothing. **After it:** 1.

## What is made

| | what | why |
|---|---|---|
| 1 | the Python project: the package `syntone`, managed by `uv` with a lock file | every later iteration works in it |
| 2 | `make check`: the lock file, format, lint, types and tests, in that order | the harness needs one clear green or red |
| 3 | a GitHub workflow that runs `make check` on every push | the same answer outside the session |
| 4 | names: a function that gives a two-word name such as "Slow Lantern" from a track's seed, skipping names already taken | tracks are named as in the design, not by date |

## Decisions

| | decision | by |
|---|---|---|
| D1 | a new track names itself with two words | operator |
| D2 | an adjective and a noun, each capitalised, from two lists of at least 100 words: quiet, concrete words about light, weather, places, materials and slow movement | agent |
| D3 | the same seed and the same taken names always give the same name | agent |
| D4 | when a name is taken the next one in a fixed order is tried; with every name taken a number is added, "Slow Lantern 2" | agent |
| D5 | Python 3.12 or newer, `src/syntone/`, ruff, ty, pytest | agent |

## Facts

- Names in the design: Slow Lantern, Glass Harbour, Night Freight, Iron Tide.
- Seeds are whole numbers from 0 to 2³¹ − 1 (the JSON files in `.factory/seed/library/`).

## Done when

- `make check` is green in the session and on GitHub, and turns red for a failing test, a lint error, a format error and
  a type error.
- The three seeds in `.factory/seed/library/` give three different names.
- 1,000 names made one after another, each added to the taken ones, are all different.
- No word is in a list twice, and no name is longer than 24 characters without its number.

## Open

Nothing.
