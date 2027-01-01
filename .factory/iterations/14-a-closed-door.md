# Iteration 14 — A closed door · from the review of 2026-12-31

**No web page can rent or delete: the review found that sound. Three smaller doors were still open to what runs on the Mac
itself. Now they are closed.**

- **Where:** a cloud session, after 13 in the same session's line, at the same time as 15, 16 or 17, 18 or 22, 19, and 20 or 21 on
  the MacBook. **Needs on `main`:** 13.

## What is made

| | what | why | findings |
|---|---|---|---|
| 1 | the runner on the rented GPU answers only what carries the secret of its rental, and refuses a foreign Host | anything that reached the tunnel's port on the Mac could give it orders | S1 |
| 2 | a read from another site is refused, and the prices are kept for a few seconds | a page could make the server call RunPod with the key, again and again | S2 |
| 3 | a write needs a secret that only the app's own page has | a program that is no browser could rent and delete | S3 |
| 4 | the plan of iteration 7 says of the Mac only what a builder needs | it named the exact machine | S4 |

## The findings

From the review of `main` at `c4fecd4`, each read twice: a reviewer found it, and a second reader tried to disprove it. The second reader's words are the check; where they correct the first, they count.

### S1 · The runner on the rented GPU answers anyone who reaches the tunnel's port on this Mac

`image/runner.py:104` · low · plausible

- **What goes wrong:** While a GPU is rented, gpunit's `ssh -L` listens on 127.0.0.1:<port> (and [::1]), a port from 20000 to 32767 chosen in src/syntone/gpu/runpod/__main__.py:305, and passes everything to the runner. The runner's handler checks no Host header, no Origin and no secret (src/syntone/gpu/runpod/remote.py:57 sends none). A web page open in the operator's browser finds the port with no-cors fetches, then points a name of its own at 127.0.0.1 (DNS rebinding), so the page and the runner are one site for the browser. It sends `PUT /tracks/<anything>` with its own orders; they queue before the operator's tracks, the operator's next track is not made within 10 minutes, the session ends as failed and the rental is paid for nothing, up to the limit. It can also read `GET /tracks/<id>/audio`, as the id (time, category, number) can be guessed. A cross-site PUT without rebinding fails: the runner answers 501 to the preflight. Not checked: whether the operator's browser asks before a public page reaches the loopback (Chrome's Local Network Access), which would stop it there.
- **The way out:** In the runner's Handler, refuse a request whose Host is not 127.0.0.1:<port> or localhost:<port>, as server/guard.py does. Better: Remote sends a secret made for the rental in a header, and the runner refuses what lacks it.
- **The check:** Every code fact holds: gpunit's library.py:293-295 binds the forward to 127.0.0.1 and [::1]; image/runner.py:104-126 checks no Host, Origin or secret and has no do_OPTIONS (so 501 to a preflight); _Runner.order (image/runner.py:53-59) queues any order first come first served; a track late by 10 minutes raises GpuFailed (src/syntone/gpu/runpod/__init__.py:143-145) and src/syntone/runner.py:403 ends the session as failed; the id is %Y%m%d-%H%M%S-<category>-<number> (runner.py:479); the port comes from __main__.py:305-311. Not provable by reading: the decisive step, that the operator's browser lets a public page reach the loopback (port scan and DNS rebinding); no file names the browser, and the reviewer left the same step open. Note on the fix: the runner listens on 8000 while the Host that Remote sends carries the tunnel's local port, so a check of the port would refuse Syntone itself; only the host name can be checked, or the per-rental secret used.

### S2 · A read by another site makes the server call RunPod with the key

`src/syntone/server/guard.py:31` · low · plausible

- **What goes wrong:** OwnOriginWrites holds only writes to their origin; every GET passes, from any site. `GET /api/offers` (src/syntone/server/make.py:105) is a read with an effect: each call sends six requests to RunPod with the operator's key (gpu/runpod/prices.py:38) and holds a server thread for up to 9 seconds. With SYNTONE_RENT=1 and a key set, a page in the operator's browser runs `new Image().src = 'http://127.0.0.1:8787/api/offers?' + n` in a loop. It reads nothing, but RunPod gets tens of requests a second under the operator's key. If RunPod then limits the key (429), Syntone's own calls fail: a new session ends with "RunPod gives no prices now", and a release is not confirmed, so a rented GPU runs on until its own stop time; the money stays within the limit. Not checked: the rate at which RunPod limits a key, and whether the browser asks before a public page reaches the loopback.
- **The way out:** In guard.py, refuse any request to /api/ whose Sec-Fetch-Site header is present and is not `same-origin` or `none`. Cache the offers for a few seconds.
- **The check:** The path in the code holds: guard.py:31 checks the origin of writes only, a GET with Host 127.0.0.1:8787 passes TrustedHostMiddleware (guard.py:20), and GET /api/offers (server/make.py:105) goes through runner.py:87 and gpu/runpod/__init__.py:105-110 to prices.py:38 with no cache and no lock: six requests with the key per call, up to 9 s (LONGEST). It needs may_rent and a key, else it returns at once without a call. The harm is not proven by reading: it needs a browser that lets a public page reach the loopback and a RunPod that limits by key at that rate; neither is in the code. If a 429 came, the rest follows as told: prices.py:64 gives 'RunPod gives no prices now', and gpunit's runpod.py has no retry.

### S3 · Any program on the Mac that is not a browser can rent and delete

`src/syntone/server/guard.py:34` · low · confirmed

- **What goes wrong:** The guard takes a write without an Origin header for the app's own; that is by design, and tests/test_server.py:91 holds it. So every process that can connect to 127.0.0.1:8787 can `POST /api/session` and rent, or mark a track as not for me and then DELETE it with its audio. A program of the operator's own user gains nothing, as it can read .env. A sandboxed app with the right to open network connections, or another user of the Mac, can read neither .env nor the music folder, yet can send this request. The server sets no ceiling: in src/syntone/server/make.py `limit` and `highest_price` have only ge=0.05 (line 26) and `tracks` has no longest length (line 58), so one request asks for a session of any size. Not checked: that macOS lets a sandboxed app connect to the loopback (from memory only).
- **The way out:** At its start the server makes a random secret, sets it as an HttpOnly, SameSite=Strict cookie with the page, and refuses a write to /api/ without it. Give Dollars and AskedBatch.tracks an upper bound on the server.
- **The check:** guard.py:34 refuses a write only when an Origin is present and foreign; tests/test_server.py:89-93 holds the write with no Origin. POST /api/session (server/make.py:137-141) starts the rental with no further question; PUT /tracks/{id}/not-for-me then DELETE /tracks/{id} (server/player.py:178-193, library.py:315-331) removes a track with its audio. No ceiling anywhere: Dollars has only ge=0.05 (make.py:26), tracks only min_length=1 (make.py:58), Batch (session.py:32) and money.stop_time (money.py:47-57) add none. Not provable from the code: who gains (that a sandboxed app reaches the loopback, and that this Mac has such an app or a second user); a rental also needs SYNTONE_RENT=1, a key and no session running.

### S4 · The public history has an e-mail address in every commit, and one plan names the Mac

`.factory/iterations/07-mac-sound.md:49` · low · confirmed

- **What goes wrong:** Every commit carries the author's e-mail address, and the plan of iteration 7 names the exact model of the Mac and its system. `AGENTS.md` asks for nothing about the operator beyond what the repository needs.
- **The way out:** Shorten the line in the plan of iteration 7 to what a builder needs. The address stays: see the decisions.
- **The check:** The line in `.factory/iterations/07-mac-sound.md` is as told, and the rule is in `AGENTS.md`. Nothing else was found in the files or in the history of all branches: no real name, no home path, no key but invented ones in tests, no audio, no database.

## Decisions

| | decision | by |
|---|---|---|
| D1 | a change of `image/` needs a new image: GitHub builds it and `make pin` pins it. The old runner is served until then, and the secret is sent to both | agent |
| D2 | the e-mail address in the commits stays: the operator set it on purpose | operator |
| D3 | tests and `make practice` get the secret the same way the page does; no way around it is built for them | agent |
| D4 | the ceiling of S3, a greatest limit and batch, is made by iteration 13 | agent |

## Done when

- `make check` is green, here and on GitHub.
- Each finding below has a test that failed before its repair, or a line in the report that says why it has none or why it was refused.
- `web/browser/rented.spec.ts` goes the whole path with the secret in place.
