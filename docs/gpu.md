# Renting a real GPU

For the operator at the MacBook: what to prepare, the five rentals of
[iteration 9](../.factory/iterations/09-test-together.md), and what to do when a GPU does not go away.
`tests/test_gpu_page.py` keeps the settings, the limits and the commands here true to the code.

**Nothing on this page was done with the real RunPod yet.** All of it is tested against a fake one, from the presets
on Make to the last verdict, and down to each call that RunPod gets. What the first run meets for the first time is
[at the end](#not-tried-yet).

```
Syntone ──▶ the helper, a process of its own ──gpunit──▶ RunPod: a GPU with our image
   └──────────────── each track, through SSH ───────────────┘
```

The helper releases the GPU when Syntone says so, and also when Syntone is gone. When the whole Mac is gone, the GPU stops
itself.

## Prepare

1. **The checks.** `make check` is green on `main`. No check can rent, also not with the two lines of step 4 in place.
2. **The tools.** `ssh -V` answers. OpenSSH comes with macOS, and Syntone uses its `ssh`, `ssh-keygen` and `ssh-keyscan`.
3. **A RunPod key** of its own for Syntone, with the smallest rights that work. In RunPod's console, under *Settings* and
   *API Keys*, make a *Restricted* one: `api.runpod.io/graphql` *Read / Write*, `api.runpod.ai` *None*. gpunit was measured
   with exactly these. RunPod has nothing finer: the key can rent, and can delete any pod of the account.
4. **The two lines.** In the project's folder, make the file `.env`. Git ignores it.

   ```sh
   RUNPOD_API_KEY=rpa_...
   SYNTONE_RENT=1
   ```

   The second line switches real renting on. Without it, or without the key, Make says which of them is missing and rents
   nothing. `make start` reads this file, once, when it starts. A variable that is set in the terminal goes before the
   file: `SYNTONE_RENT=0 make start` cannot rent. `make practice` reads it too, and rents nothing, whatever it says.
5. **The balance.** Read it in the console, under *Billing*, and write it down. The five rentals together cost about $0.25,
   and by their limits at most $0.80.
6. **The image** that the GPU runs can still be pulled. This prints `200`:

   ```sh
   image=$(cut -d ' ' -f 1 src/syntone/gpu/runpod/image.txt)
   token=$(curl -s 'https://ghcr.io/token?scope=repository:alxb1t/syntone:pull' | cut -d '"' -f 4)
   curl -s -o /dev/null -w '%{http_code}\n' -H "Authorization: Bearer $token" \
     -H 'Accept: application/vnd.docker.distribution.manifest.v2+json' \
     -H 'Accept: application/vnd.oci.image.manifest.v1+json' \
     "https://ghcr.io/v2/alxb1t/syntone/manifests/${image#*@}"
   ```

7. **Nothing is rented yet.** Ask RunPod, as [below](#is-it-gone).

## What a rental costs

The prices were $0.25 to $0.28 an hour on 2026-12-25; Make shows those of now. The costs here are at $0.28, the disk included.
Make counts the hourly price alone, from *starting* until the release is confirmed: the disk is $0.0045 an hour on top.

**The highest price** is $0.30 an hour, unless another one is typed in the confirmation: all three GPUs are below it. Any of
them may be rented, the first one that is free. Make estimates with that one, and counts the limit for the dearest.

| step in Make | takes | costs |
|---|---|---|
| waiting for a GPU | as long as there is none | nothing |
| starting | not known yet: RunPod loads our image, 5 GB. A GPU that is not there after 7 minutes is given back | $0.005 a minute |
| loading the models | about 3 minutes: 10 GB to download, then to load | $0.015 |
| making a track of 5 minutes | about 1 minute | $0.005 |
| releasing | some seconds | nothing to speak of |

**The spend limit** becomes the time after which the GPU stops itself. The slowest start and the stop are taken off first, so
that not even a rental where everything is slow passes the limit. It also means that a rental ends well before the limit is
spent. Syntone ends it earlier still, and copies nothing after that: 70 seconds before the time in the second column is over,
counted from *starting* on, for the release can take a minute. The GPU counts only from the moment when our image runs, so
its own time ends later by the whole start. Make says the second column under the limit, before anything is rented. For the
dearest GPU of $0.28 an hour:

| limit | the GPU stops itself after | and at the latest, from the moment it is asked for |
|---|---|---|
| $0.10 | 10 min | 21 min |
| $0.15 | 21 min | 32 min |
| $0.25 | 42 min | 53 min |

Make lets nobody rent with a limit that is too low for the batch, and says which one it needs: $0.09 for one track of 5
minutes, $0.10 for three, $0.14 for nine. That is counted with the usual times. When *starting* and *loading the
models* together take longer than 5 minutes, the last tracks can still be missing in the end, and the money is safe.

## The five rentals

Before each: say the price, wait for the yes. After each: [is it gone?](#is-it-gone) Then compare the cost in Make with the
[bill](#the-bill). Start with `make start`, and keep a second terminal open on the log:

```sh
tail -F ~/Music/syntone/.gpunit/log
```

| | what | Make says about | limit | look at |
|---|---|---|---|---|
| 1 | one track | $0.03 | $0.15 | the time of each step, above all *starting*; the track, by ear |
| 2 | nine tracks, one of each preset | $0.06 | $0.25 | each track lands in both apps while the next is made |
| 3 | three tracks; *Stop now* while the second is made | $0.04 | $0.15 | the pill says that the GPU is released; the tracks made before are there |
| 4 | three tracks; quit, with Ctrl-C in the terminal, while the second is made | $0.04 | $0.15 | `make start` ends only once the GPU is released; the next start says *Syntone was quit*, and how many tracks were kept |
| 5 | three tracks; Wi-Fi off while the first is made | $0.04 | $0.10 | the GPU stops itself |

What Make says is at $0.25 an hour. `make practice` shows how the first four look, for free.

**If *starting* took more than 5 minutes in rental 1**, take the next higher limit for the others: the time of the GPU counts
from *starting* on.

**While the first one runs**, see that the Mac stays awake: `pmset -g assertions | grep caffeinate` prints a line, and none any
more after the release. A closed lid still puts it to sleep.

**Rental 5** needs a phone that is not on the same Wi-Fi, with RunPod's console open.

1. Take the limit of $0.10: that is what makes this test short. With $0.25 the GPU would run on for 42 minutes.
2. Once the first track is being made, switch the Mac's Wi-Fi off, and write down the time.
3. After a minute or two Make says that the session has failed, and that the release is not confirmed. That is right: nobody
   could tell RunPod.
4. On the phone the GPU still runs. It has to stop by itself within 10 minutes, and 21 minutes after it was asked for at the
   very latest. A stopped GPU costs nothing more, but stays in the list.
5. Switch the Wi-Fi on, and press *Release again*. Now it leaves the list, too.

If it has not stopped after those 21 minutes, delete it on the phone, and go on with nothing until that is understood.

## Is it gone?

Syntone's own word is not enough. Ask RunPod, in one of two ways:

- **In the console**, <https://console.runpod.io/pods>: no pod named `gpunit-syntone`.
- **In the project's folder.** This prints each pod with that name and our image, also a stopped one; `[]` is none. An error
  means that it is not known.

  ```sh
  uv run --env-file .env python -c \
    'from gpunit.runpod import RunPod; print(RunPod().list("syntone", "ghcr.io/alxb1t/syntone"))'
  ```

## When it is not

In this order, until the list is empty:

1. **Release again**, the button in Make. When Syntone does not run, `make start`: it asks for the release before anything
   else. The key has to be in `.env` for that; the switch may be off. Syntone asks RunPod only when the music folder says that
   something may be rented. If it does not, start a session with one track: Syntone looks for pods with our name before it
   rents. When there is one, the session fails, and Make says that a GPU is still rented that the music folder does not know;
   nothing new is rented, all of these pods are deleted, and what they have cost is only in the bill. That would also take the GPU of a second Syntone with another music folder: never let
   two of them rent at the same time.
2. **Look at the log**, `~/Music/syntone/.gpunit/log`. It says what RunPod answered. A helper whose Syntone is gone goes on
   by itself, with pauses of up to 5 minutes, until RunPod confirms the release or the GPU has stopped itself for sure. It
   keeps the Mac awake meanwhile. Let it work; `the helper is process …` in the log is its number, and
   `ps -p <number>` says whether it is there.
3. **Without Syntone.** Quit it, then in the project's folder:

   ```sh
   project=$PWD
   cat > /tmp/syntone.toml <<END
   project = "syntone"
   image = "$(cut -d ' ' -f 1 src/syntone/gpu/runpod/image.txt)"
   gpus = ["any"]
   vram_gb = 20
   ceiling = "5m"
   disk_gb = 30
   END
   cd ~/Music/syntone
   uv run --project "$project" --env-file "$project/.env" gpunit down --spec /tmp/syntone.toml
   cd "$project"
   ```

   It deletes what the music folder says is rented, and every other pod of ours. Of the file only the first two lines count;
   gpunit wants the others there. If it ends with `JSONDecodeError`, a power cut has damaged the file with the name of the
   pod. Syntone goes on without it, gpunit does not: `rm ~/Music/syntone/.gpunit/pod`, and the same commands again.
4. **In the console**, terminate the pod. *Stop* is not enough: a stopped one stays in the list. Then start Syntone once
   more, so that it sees that nothing is rented.

A GPU that has stayed on is a fault: no other rental until it is found.

**After a crash**, of Syntone or of the Mac, the next `make start` asks for the release first. Then Make says *Syntone was quit*
and *Syntone ended without releasing the GPU*, with the number of tracks that were kept. The cost there is the most that it can
have been, as nobody knows when the GPU went: the bill has the real one.

## The bill

```sh
uv run --env-file .env gpunit spend --days 1
```

It says what RunPod has billed today, by its own day, which ends at midnight UTC. A rental can show up in it a while later.
The balance in the console is the other way to see it.

## Where the logs are

| | |
|---|---|
| `~/Music/syntone/.gpunit/log` | the helper: each step of a rental, each answer of RunPod that was not good, and the last lines of the GPU's own log when something broke on it |
| the terminal of `make start` | Syntone itself |
| `~/.local/state/gpunit/ledger.jsonl` | gpunit: a line for each GPU that was ever rented |

The key is in none of them.

## Not tried yet

- **A session of Make on a real GPU.** The steps, their times and the costs above are from the prototype and RunPod's prices, not
  from a rental with this code.
- **RunPod's own stop time.** Each request for a GPU has the field `stopAt`, for the case that the Mac is gone before the GPU
  runs. If RunPod refuses that field, or anything else in the request, it looks like *no stock*: Make tries again and again
  although GPUs are free. The log then has the reason: `create on 'NVIDIA RTX A4500' returned HTTP 400`.
- **How long the image takes to load.** gpunit gives the GPU back when it is not reached within 7 minutes. Make then says that
  the GPU failed. If that is just too short, `WAITING` in `src/syntone/gpu/runpod/money.py` is the number to change; every
  limit then gives a little less time.
- **The NVIDIA driver in our image.** RunPod puts it into the image, which is built on Void Linux, when the GPU starts. If
  PyTorch does not find it, Make says `There is no GPU here that PyTorch can use`.
- **ACE-Step on the GPU**, in this image: whether the models load, and fit into 20 GB. The last lines of its log are kept.
- **A Mac.** `caffeinate`, macOS's own OpenSSH, and the checks of this code were never run on one.
- **The commands and addresses of this page.** The command for the image was run as it is here. Those that ask RunPod were run against the fake
  one. What RunPod's console is called and says, and the command for the bill, are from its documentation and gpunit's.

## Building the image again

Needed after a change in `image/`: `make check` is red until the new image is pinned. It costs nothing, and needs `gh`, signed
in to GitHub.

```sh
git push
make image      # GitHub builds, tries and publishes it, in about half an hour
make pin        # once that run is green: writes the new digest into image.txt
```

Then run `make check`, and commit `src/syntone/gpu/runpod/image.txt`.
