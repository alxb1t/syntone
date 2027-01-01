# Renting a real GPU

For the operator at the MacBook: what to prepare, the four rentals that are left of
[iteration 9](../.factory/iterations/09-test-together.md), and what to do when a GPU does not go away.
`tests/test_gpu_page.py` keeps the settings, the limits and the commands here true to the code.

**Two sessions of Make were made on real GPUs**, on 2026-12-31: three tracks, then four, for $0.05 each. The times below are
theirs. What no rental has met yet is [at the end](#not-tried-yet), and after it [what is not known](#not-known-yet).

```
Syntone ──▶ the helper, a process of its own ──gpunit──▶ RunPod: a GPU with our image
   └──────────────── each track, through SSH ───────────────┘
```

Nobody but Syntone gives the GPU work. SSH ends at a port of the Mac, which any program there can reach, and perhaps a web
page. So each rental has a secret of its own: RunPod passes it to the GPU, and the program there refuses whoever does not
send it, or asks for it by another name than the Mac's own. It counts for this one rental.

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
5. **The balance.** Read it in the console, under *Billing*, and write it down. The four rentals together cost about $0.24,
   and by their limits at most $0.70. Keep it small, and leave RunPod's automatic top-up off: the balance is then the most
   that a fault can cost, also the one that [no limit bounds](#not-known-yet).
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

Make shows the prices of now. The costs here are at $0.28, the disk included. Make counts the hourly price alone, from *starting*
until the release is confirmed: the disk is $0.0045 an hour on top.

**Six GPUs** can run the model. Syntone tries them in this order and takes the first one that is free:

| | an hour, on 2026-12-31 |
|---|---|
| RTX A4500, RTX A5000, RTX 4000 Ada | $0.25 to $0.28 |
| L4, RTX PRO 4500, RTX 4090 | $0.69 to $0.89 |

**The highest price** is $0.30 an hour, unless another one is typed in the confirmation. So the second row is never rented
unasked. When none of the first row is free, Make names the cheapest one that is. While a session waits, one button rents it at once, and
says what that costs and up to which limit: the limit rises to what the batch needs at that price, when it was lower.
Make estimates with the GPU that is free, and counts the limit for the dearest one up to the highest price. At $0.69 an hour three
tracks cost about $0.13 and need a limit of $0.30.

| step in Make | takes | costs |
|---|---|---|
| waiting for a GPU | as long as there is none: it asks every 30 seconds | nothing |
| starting | 5 minutes: RunPod loads our image, 5 GB. A GPU that is not reached within 10 minutes is given back | $0.024 |
| loading the models | 1 minute | $0.005 |
| making a track of 5 minutes | 85 seconds, and up to 10 more to copy it | $0.008 |
| releasing | a second | nothing to speak of |

**The spend limit** becomes the time after which the GPU stops itself. The slowest start and the stop are taken off first, so
that not even a rental where everything is slow passes the limit. It also means that a rental ends well before the limit is
spent. Syntone ends it earlier still, and copies nothing after that: 70 seconds before the time in the second column is over,
counted from *starting* on, for the release can take a minute. The GPU counts only from the moment when our image runs, so
its own time ends later by the whole start. Make says the second column under the limit, before anything is rented. For the
dearest GPU of $0.28 an hour:

| limit | the GPU stops itself after | and at the latest, from the moment it is asked for |
|---|---|---|
| $0.15 | 18 min | 32 min |
| $0.25 | 39 min | 53 min |
| $0.30 | 49 min | 63 min |

Make lets nobody rent with a limit that is too low for the batch, and says which one it needs: $0.11 for one track of 5
minutes, $0.13 for three, $0.17 for nine. That is counted with the usual times. When *starting* and *loading the
models* together take longer than 6 minutes, the last tracks can still be missing in the end, and the money is safe.
Whoever asks, Syntone rents nothing with a limit that leaves less time than one track of 5 minutes takes by the table
above: at $0.28 an hour it refuses $0.10 and names $0.15, the next step of 5 cents. So Make counts a
shorter batch as one such track, for the limit alone.

The limit is what a rental costs when nobody releases it. So Syntone takes no limit above $5.00 and no batch of more than 45
tracks, neither on Make nor from another program that asks the server: `25` typed for `0.25` rents nothing. The highest price
has the same greatest value.

**The Mac's disk** has to take the whole batch, or what it does not take is made, paid for and lost. Syntone counts 87 MB for
a track of 5 minutes, which is the most it can be; as a rule it is about 50 MB. While the disk that `library/` in the music
folder is on has less room than that for the batch, no GPU is asked for, and Make says how much is free and how much is
needed. A track that the disk does not take all the same ends the session at once: the GPU is released, what was copied
before is kept, and Make names the disk as what failed. A database that another program holds does not end a session: the
step is written again for 1 minute, and only then has the session failed. A track that is copied and cannot be measured, as
when the Mac is short of memory, is not lost either: its row in Make stays at *measuring*, and the next `make start` measures
it. Only one whose file is damaged has failed, and *Make the missing* makes it again.

## The four rentals

Before each: say the price, wait for the yes. After each: [is it gone?](#is-it-gone) Then compare the cost in Make with the
[bill](#the-bill). Start with `make start`, open the app by the link that it says when this browser has not had it yet, and
keep a second terminal open on the log:

```sh
tail -F ~/Music/syntone/.gpunit/log
```

| | what | Make says about | limit | look at |
|---|---|---|---|---|
| 1 | nine tracks, one of each preset | $0.09 | $0.25 | each track lands in both apps while the next is made |
| 2 | three tracks; *Stop now* while the second is made | $0.05 | $0.15 | the pill says that the GPU is released; the tracks made before are there |
| 3 | three tracks; quit, with Ctrl-C in the terminal, while the second is made | $0.05 | $0.15 | `make start` ends only once the GPU is released; the next start says *Syntone was quit*, and how many tracks were kept |
| 4 | three tracks; Wi-Fi off while the first is made | $0.05 | $0.15 | the GPU stops itself |

What Make says is at $0.25 an hour. `make practice` shows how the first three look, for free.

**While the first one runs**, see that the Mac stays awake: `pmset -g assertions | grep caffeinate` prints a line, and none any
more after the release. A closed lid still puts it to sleep. Asleep, Syntone releases nothing, and the GPU runs on until it
stops itself, with the limit spent: so Make says, as long as a GPU is rented, to keep the lid open. A release that is not
confirmed keeps the Mac awake, too, until the GPU should have stopped itself. Syntone tries on after that, whenever the Mac
is awake.

**Rental 4** needs a phone that is not on the same Wi-Fi, with RunPod's console open.

1. Take the limit of $0.15: that is what makes this test short. With $0.25 the GPU would run on for 39 minutes.
2. Once the first track is being made, switch the Mac's Wi-Fi off, and write down the time.
3. After a minute or two Make says that the session has failed, and that the release is not confirmed, with the reason:
   RunPod gave no answer. That is right: nobody could tell RunPod. Syntone tries again by itself, and Make says so. Leave
   the Wi-Fi off: this rental is to show that the GPU stops without the Mac.
4. On the phone the GPU still runs. It has to stop by itself within 18 minutes, and 32 minutes after it was asked for at the
   very latest. A stopped GPU stays in the list. What it costs there is [not known yet](#not-known-yet).
5. Switch the Wi-Fi on. Syntone's next try deletes the GPU, and it leaves the list, too. That try comes within 5 minutes,
   and at once with *Release again*. Once the limit is spent, Make says *By now the GPU should have stopped itself*, and
   Syntone goes on trying all the same.

If it has not stopped after those 32 minutes, delete it on the phone, and go on with nothing until that is understood.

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

1. **Read the reason, and wait or press Release again.** Make says why the last try failed: no key, a key that RunPod does
   not accept, no answer, the number that RunPod answered, or the last words of a helper that has ended by itself. Syntone
   tries again by itself after 5 seconds, then 10, and so on up to every 5 minutes, until RunPod confirms the release. It
   goes on once the limit is spent, too: the GPU should have stopped itself by then, and is still to be deleted. *Release
   again*, the button in Make, makes the next try come at once. When Syntone does not run, `make start`: it asks for the
   release before anything else. The key has to be in `.env` for that; the switch may be off. Syntone asks
   RunPod when the music folder says that something may be rented: gpunit's files there, or the session before, when it had
   a GPU that nobody released. If neither does, start a session with one track: Syntone looks for pods with our name before it
   rents. When there is one, the session fails, and Make says that a GPU is still rented that the music folder does not know;
   nothing new is rented, all of these pods are deleted, and what they have cost is only in the bill. That would also take the GPU of a second Syntone with another music folder: never let
   two of them rent at the same time.

   **The music folder is gone**, with its disk or moved, while a GPU is rented: that confirms nothing. Syntone and its helper
   keep in mind that there is one, go on asking RunPod, and say that it is released once RunPod says so. They need no file for
   that; only the log may be missing. A start with a new, empty folder knows nothing of that GPU: put the old folder back
   first, or start a session with one track, as above.
2. **Look at the log**, `~/Music/syntone/.gpunit/log`. It says what RunPod answered; a try that goes as one before adds no
   line. A helper whose Syntone is gone goes on
   by itself, with pauses of up to 5 minutes, until RunPod confirms the release or the GPU has stopped itself for sure. A GPU
   of which only the session before tells is taken to run for a day from the first try on, however often Syntone starts. It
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
| `~/Music/syntone/.gpunit/log` | the helper: each step of a rental, each answer of RunPod that was not good, and the last lines of the GPU's own log when something broke on it. Above 1 MB it begins anew, and the one before is `log.before` |
| the terminal of `make start` | Syntone itself |
| `~/.local/state/gpunit/ledger.jsonl` | gpunit: a line for each GPU that was ever rented |

The RunPod key is in none of them, and neither is the secret of a rental. The terminal has the link that lets a browser rent: leave out the line `Open Syntone:` when
you show it to somebody.

## Not tried yet

- **A GPU that has to end by itself**: *Stop now*, quitting, and a Mac that is gone. The four rentals above are for that.
- **RunPod's own stop time**, the field `stopAt`. RunPod accepts it; whether it stops a GPU was not seen:
  [below](#not-known-yet).
- **The image that asks for the secret of a rental.** The two sessions above were made with the one before it. Should
  the two not agree, Make says *The GPU refuses what Syntone asks of it*, or *The GPU failed: the program on it has ended:
  SYNTONE_SECRET is not set*. Either ends the session before the first track, and the GPU is given back.
- **The three dearer GPUs.** They have the memory, and a driver as new as the image needs is asked for with each.
- **A start of more than 10 minutes.** gpunit gives such a GPU back, and Make says that the GPU failed. `WAITING` in
  `src/syntone/gpu/runpod/money.py` is the number; with a higher one every limit gives a little less time.

**A refused request.** RunPod refuses every request that it does not take in the same way, and only its words tell why: the
log has them, as `create on 'NVIDIA RTX A4500' returned HTTP 400: …`. Which words it has was not collected. So Syntone goes
by these rules, and hides no refusal of a GPU that the prices call free:

- **It stays**, when the words speak of the balance, a limit, the image and the like. Make says *No GPU can be rented: RunPod
  refused the request for the NVIDIA RTX A4500, which its prices call free: …*, and a session ends with that when its first
  request is refused.
- **It is about stock**, when they speak of that, as in *There are no instances currently available*. Then Syntone waits. When
  that comes for a GPU that the prices call free 3 times in a row, Make shows RunPod's words.
- **Nobody can tell**, when they are others, or speak of both, as in *No instances are currently available at or below your
  maximum price*. Syntone waits, and Make shows them from the first time on. When the prices say that the GPU is taken, words
  that speak of neither count as *no stock*.

Waiting costs nothing, and goes on until there is a GPU or you press *Give up*: read what Make shows under *The last try
failed*. The words of the first two rules are `TO_STAY` and `ABOUT_STOCK` in `src/syntone/gpu/runpod/provider.py`; a word
that was missing there belongs to one of them.

## Not known yet

Two things that only a real rental shows. Until they are seen, a small balance at RunPod with its automatic top-up off is the
guard: the balance is the most that either can cost.

**Whether RunPod keeps its own stop time.** Each request for a GPU has the field `stopAt`: the time of day by which RunPod is
to stop the GPU. RunPod accepts it. Nobody has seen it stop one. It is a time of day that the Mac counts. So while the Mac's
clock is more than 2 minutes from RunPod's, Make rents nothing and says to set the clock right.

`stopAt` is the only guard in one case: the Mac is off or asleep before our image runs, and the image never comes to run, as
when RunPod's pull of it hangs. The GPU's own stop time counts only once the image runs, and a Mac that sleeps gives nothing
back. If RunPod does not stop the GPU then, it costs its hourly price until the Mac is awake and Syntone releases it, or
until the balance is spent. No limit bounds that.

To try it, rent for one track with a limit of $0.15, with a phone as for rental 4:

1. As soon as Make says *starting*, switch the Mac's Wi-Fi off, and write down the time. Leave it off.
2. Watch on the phone when the GPU stops. About 18 minutes after our image began to run, some 23 minutes after it was asked
   for, it was the GPU's own stop time. That shows that this one needs no Mac from the start on. It does not show `stopAt`,
   for it comes later, 30 minutes after the GPU was asked for. Only a GPU whose image never runs shows it, and Syntone cannot
   ask for such a one.
3. A GPU that stops only at those 30 minutes was stopped by RunPod: `stopAt` works, and the GPU's own stop time did not.
   One that still runs after 32 minutes was stopped by nothing: delete it on the phone, and go on with nothing until that is
   understood.
4. Switch the Wi-Fi on. Syntone's next try deletes the GPU, or *Release again* does, as in rental 4. Then:
   [is it gone?](#is-it-gone)

**What a stopped GPU costs.** A GPU that has stopped itself is not deleted. It stays in RunPod's list, with its disk of 30 GB,
until Syntone deletes it. This page used to say that it costs nothing more. gpunit's own documents say that the disk of a
stopped pod is billed until the pod is deleted. Nobody has looked at a bill for it.

It matters when nobody deletes the GPU for long. Syntone tries for as long as it runs, every 5 minutes at least while the Mac
is awake. When it does not run, only the next `make start` does; the Mac app never does. Billed as while the GPU runs, the
disk is $0.0045 an hour: about 4 cents in 10 hours, and $3.00 in a month.

To try it, at the end of rental 4:

1. When the GPU has stopped itself, leave the Wi-Fi off until Make says *By now the GPU should have stopped itself*. Then
   quit Syntone, and wait until its helper is gone, too: `ps -p <number>`, with the number that the log has last. It tries
   once more, and ends. Only then switch the Wi-Fi on. Do not start Syntone: a start deletes the GPU.
2. An hour later, read [the bill](#the-bill), with `--days 2` in the place of `--days 1`, and write it down.
3. Ten hours later or more, read it again in the same way. An hour alone is half a cent, which a bill in whole cents does
   not show.
4. `make start`, which deletes it, and see that [it is gone](#is-it-gone).

If the second bill is higher, a stopped GPU costs money. Then a GPU that has stopped itself is to be deleted on the same
day, and this page and `src/syntone/gpu/runpod/money.py` are to say so.

## Building the image again

Needed after a change in `image/`: `make check` is red until the new image is pinned. It costs nothing, and needs `gh`, signed
in to GitHub.

```sh
git push
make image      # GitHub builds, tries and publishes it, in about half an hour
make pin        # once that run is green: writes the new digest into image.txt
```

Then run `make check`, and commit `src/syntone/gpu/runpod/image.txt`.
