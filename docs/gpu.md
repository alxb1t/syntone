# Renting a real GPU

This guide is for you if you want your own Syntone to make tracks with the real model, on a GPU that you rent at
[RunPod](https://www.runpod.io). It says what to prepare, what a rental costs, how to see that the GPU is gone, and what
to do when it is not. To try Make without an account and without money, use `make practice`: it never rents anything.

**What was tried.** Two sessions were made on real GPUs, on 2026-12-31: three tracks, then four, for $0.05 each. The times
below are theirs. Much of the rest has at most been tested against a pretend RunPod: read what is [not tried
yet](#not-tried-yet) and [not known yet](#not-known-yet) before you rent. `tests/test_gpu_page.py` keeps the settings, the
limits and the commands here true to the code.

**If you read only this:**

- Keep a small balance at RunPod, with its automatic top-up off. It is the last guard when everything else fails.
- Keep your computer awake and its lid open until Make says that the GPU is released.
- After each session, ask RunPod itself: [is it gone?](#is-it-gone)

## What happens

```
Syntone ──▶ the helper, a process of its own ──gpunit──▶ RunPod: a GPU with our image
   └──────────────── each track, through SSH ───────────────┘
```

You choose presets in Make, see the price, set a spend limit and confirm. The helper then rents one GPU, through
[gpunit](https://github.com/alxb1t/gpunit). The GPU loads the models and makes the tracks one after the other, and each is
copied to your disk as soon as it is made. After the last one the GPU is released, which deletes it at RunPod.

Three things end a rental that goes another way:

- **Syntone** releases the GPU when you stop the session, when you quit, when something fails, and before the limit is spent.
- **The helper** releases it when Syntone itself is gone, as after a crash.
- **The GPU** stops itself once its time is over, when your whole computer is gone or cannot reach RunPod.

On a real GPU only the release after the last track has been seen so far: [no rental has shown these three](#not-tried-yet).
The first two have tests, against a pretend RunPod. Of the third only the time is tested: that it keeps within the limit, and
that the GPU is given it. The stop itself is the work of gpunit's `boot.py` in the image, and no test of this project lets it
come to that.

**Nobody but Syntone gives the GPU work.** SSH ends at a port of your computer, which any program there can reach, and perhaps
a web page. So each rental has a secret of its own: RunPod passes it to the GPU, and the program there refuses whoever does
not send it, or asks for it by another name than your computer's own. It counts for this one rental.

## Prepare

1. **An account at RunPod with a small balance.** Leave RunPod's automatic top-up off: the balance is then the most that a
   fault can cost, also where [the limit does not hold](#the-spend-limit). Read it in the console, under *Billing*, and write it
   down, to compare it afterwards.
2. **The tools.** Syntone runs, as the [README](../README.md#try-it) says, and `ssh -V` answers. Syntone uses the `ssh`,
   `ssh-keygen` and `ssh-keyscan` of OpenSSH, which comes with macOS. On Linux you may have to install it.
3. **A RunPod key** of its own for Syntone, with the smallest rights that work. In RunPod's console, under *Settings* and
   *API Keys*, make a *Restricted* one: `api.runpod.io/graphql` *Read / Write*, `api.runpod.ai` *None*. gpunit was
   measured with exactly these. RunPod has nothing finer: the key can rent, and can delete any pod of the account. A pod
   is what RunPod calls a rented GPU.
4. **The two lines.** In the project's folder, make the file `.env`. Git ignores it.

   ```sh
   RUNPOD_API_KEY=rpa_...
   SYNTONE_RENT=1
   ```

   The second line switches real renting on. Without it, or without the key, Make says which of them is missing and rents
   nothing. `make start` reads this file, once, when it starts. A variable that is set in the terminal goes before the
   file: `SYNTONE_RENT=0 make start` cannot rent. `make practice` reads it too, and rents nothing, whatever it says.
5. **The checks.** `make check` is green, here or [on GitHub](https://github.com/alxb1t/syntone/actions/workflows/check.yml).
   No check can rent, also not with the two lines of step 4 in place.
6. **The image** that the GPU runs is built by this project, and is public. This prints `200` when it can be pulled:

   ```sh
   image=$(cut -d ' ' -f 1 src/syntone/gpu/runpod/image.txt)
   token=$(curl -s 'https://ghcr.io/token?scope=repository:alxb1t/syntone:pull' | cut -d '"' -f 4)
   curl -s -o /dev/null -w '%{http_code}\n' -H "Authorization: Bearer $token" \
     -H 'Accept: application/vnd.docker.distribution.manifest.v2+json' \
     -H 'Accept: application/vnd.oci.image.manifest.v1+json' \
     "https://ghcr.io/v2/alxb1t/syntone/manifests/${image#*@}"
   ```

7. **Nothing is rented yet.** Ask RunPod, as [below](#is-it-gone).

Then `make start`, open the app by the link in the terminal when this browser has not had it yet, and begin with a few
tracks. This page says `~/Music/syntone` for the music folder: if you have set `SYNTONE_FOLDER`, take that one in its place.

## What a rental costs

At $0.25 an hour three tracks of 5 minutes cost about $0.05, and nine about $0.09. Make shows the prices of now, and what
your batch will cost at them, before anything is rented.

Make counts the hourly price alone, from *starting* until the release is confirmed: the disk is $0.0045 an hour on top.

**Six GPUs** have the memory for the model. Syntone tries them in this order and takes the first one that is free:

| | an hour, on 2026-12-31 |
|---|---|
| RTX A4500, RTX A5000, RTX 4000 Ada | $0.25 to $0.28 |
| L4, RTX PRO 4500, RTX 4090 | $0.69 to $0.89 |

**The highest price** is $0.30 an hour, unless you type another one in the confirmation. So the second row is never rented
unasked.

- **When none of the first row is free**, Make names the cheapest one that is. While a session waits, one button rents it at
  once, and says what that costs and up to which limit: the limit rises to what the batch needs at that price, when it was
  lower. At $0.69 an hour three tracks cost about $0.13 and need a limit of $0.30.
- **Make estimates** with the GPU that is free, and counts the limit for the dearest one up to the highest price.

Step by step, at $0.28 an hour, the disk included:

| step in Make | takes | costs |
|---|---|---|
| waiting for a GPU | as long as there is none: it asks every 30 seconds | nothing |
| starting | 5 minutes: RunPod loads our image, 5 GB. A GPU that is not reached within 10 minutes is given back | $0.024 |
| loading the models | 1 minute | $0.005 |
| making a track of 5 minutes | 85 seconds, and up to 10 more to copy it | $0.008 |
| releasing | a second | nothing to speak of |

## The spend limit

**The limit is what a rental is to cost at most when nobody releases it.** It becomes the time after which the GPU stops
itself. A slow start, of up to about 12 minutes, and the stop are taken off first. So a rental as a rule ends well before the
limit is spent.

**What the limit rests on:** one of these two has to work.

- **Syntone releases the GPU** in time. For that your computer has to be awake, and RunPod has to answer it.
- **The GPU stops itself** in time. It does not when our image runs later than about 12 minutes after the GPU was asked for,
  or never, for its time counts only from then on; when the machine at RunPod starts anew, for then its time begins again;
  or when RunPod does not carry out the stop that it asks for.

When both fail, only [RunPod's own stop time](#whether-runpod-keeps-its-own-stop-time) is left, which nobody has seen work.
Without it the rental costs more than the limit. [The disk of a GPU that has stopped itself](#what-a-stopped-gpu-costs) may
also cost more, until the GPU is deleted. **A small balance, with the automatic top-up off, bounds all of it.**

For the dearest GPU of $0.28 an hour:

| limit | the GPU stops itself after | and at the latest, from the moment it is asked for |
|---|---|---|
| $0.15 | 18 min | 32 min |
| $0.25 | 39 min | 53 min |
| $0.30 | 49 min | 63 min |

**Syntone ends it earlier still**, and copies nothing after that: 70 seconds before the time in the second column is over,
counted from *starting* on, for the release can take a minute. The GPU counts only from the moment when our image runs, so
its own time ends later by the whole start. Make says the second column under the limit, before anything is rented.

**The lowest limit.** Make does not let you rent with a limit that is too low for the batch, and says which one it needs:
$0.11 for one track of 5 minutes, $0.13 for three, $0.17 for nine. That is counted with the usual times. When *starting* and
*loading the models* together take longer than 6 minutes, the last tracks can still be missing in the end, and the money
is safe.

Whoever asks, Syntone rents nothing with a limit that leaves less time than one track of 5 minutes takes by the table
above: at $0.28 an hour it refuses $0.10 and names $0.15, the next step of 5 cents. So Make counts a shorter batch as one
such track, for the limit alone.

**The greatest.** Syntone takes no limit above $5.00 and no batch of more than 45 tracks, neither on Make nor from another
program that asks the server: `25` typed for `0.25` rents nothing. The highest price has the same greatest value.

## Room on the disk

Your disk has to take the whole batch, or what it does not take is made, paid for and lost. Syntone counts 87 MB for a
track of 5 minutes, which is the most it can be; as a rule it is about 50 MB.

- **Too little room before:** while the disk that `library/` in the music folder is on has less room than that for the
  batch, no GPU is asked for, and Make says how much is free and how much is needed.
- **No library:** none is asked for either while the music folder, its `library/` or its `syntone.db` is gone, as when a disk
  is pulled out.
- **A track that the disk does not take all the same**, or for which there is no library any more, ends the session at once.
  The GPU is released, what was copied before is kept, and Make says what was wrong.
- **A database that another program holds** does not end a session: the step is written again for 1 minute, and only then has
  the session failed.
- **A track that is copied and cannot be measured**, as when your computer is short of memory, is not lost either. Its row in
  Make stays at *measuring*, and the next `make start` measures it. Only one whose file is damaged has failed, and *Make the
  missing* makes it again.

## While a GPU is rented

**Keep the computer awake, and its lid open.** Asleep, Syntone releases nothing, and the GPU runs on until it stops
itself, with the limit spent. Make says so, too, as long as a GPU is rented.

- **A Mac** is kept awake by Syntone: `pmset -g assertions | grep caffeinate` prints a line, and none any more after the
  release. A closed lid still puts it to sleep.
- **On Linux** Syntone does nothing against the sleep: switch it off yourself for that time. Both real sessions were made
  from a Mac.
- **A release that is not confirmed** keeps a Mac awake, too, until the GPU should have stopped itself. Syntone tries on
  after that, whenever the computer is awake.

**To end it early**, press *Stop now*: it releases the GPU and keeps what is already made. Ctrl-C in the terminal does the
same and then ends Syntone. If RunPod does not answer, that can take a few minutes, and a second Ctrl-C does not wait for
it. Then the GPU may still be rented: the helper goes on trying to release it, and so does the next `make start`.

**To see more**, open a second terminal on the log:

```sh
tail -F ~/Music/syntone/.gpunit/log
```

## Is it gone?

Syntone's own word is not enough. After each session ask RunPod, in one of two ways:

- **In the console**, <https://console.runpod.io/pods>: no pod named `gpunit-syntone`.
- **In the project's folder.** This prints each pod with that name and our image, also a stopped one; `[]` is none. An error
  means that it is not known.

  ```sh
  uv run --env-file .env python -c \
    'from gpunit.runpod import RunPod; print(RunPod().list("syntone", "ghcr.io/alxb1t/syntone"))'
  ```

## When it is not

Go through these in order, until the list is empty. A GPU that has stayed on is a fault: rent no other until you know why.

### 1. Read the reason, and wait or press Release again

Make says why the last try failed: no key, a key that RunPod does not accept, no answer, the number that RunPod answered,
or the last words of a helper that has ended by itself.

Syntone tries again by itself after 5 seconds, then 10, and so on up to every 5 minutes, until RunPod confirms the
release. It goes on once the limit is spent, too. Then Make says *By now the GPU should have stopped itself*; it is still
to be deleted. *Release again*, the button in Make, makes the next try come at once.

**When Syntone does not run**, `make start`: it asks for the release before anything else. The key has to be in `.env` for
that; the switch may be off. Syntone asks RunPod when the music folder says that something may be rented: gpunit's files
there, or the session before, when it had a GPU that nobody released.

**If the music folder says neither**, start a session with one track: Syntone looks for pods with our name before it
rents. When there is one, the session fails, and Make says that a GPU is still rented that the music folder does not know.
Nothing new is rented, all of these pods are deleted, and what they have cost is only in the bill.

That would also take the GPU of a second Syntone with another music folder: never let two of them rent at the same time on
one RunPod account.

**If the music folder is gone**, with its disk or moved, while a GPU is rented: that confirms nothing. Syntone and its
helper keep in mind that there is one, go on asking RunPod, and say that it is released once RunPod says so. They need no
file for that; only the log may be missing. A start with a new, empty folder knows nothing of that GPU: put the old folder
back first, or start a session with one track, as above.

### 2. Look at the log

`~/Music/syntone/.gpunit/log` says what RunPod answered; a try that goes as one before adds no line.

A helper whose Syntone is gone goes on by itself, with pauses of up to 5 minutes, until RunPod confirms the release or the
GPU should have stopped itself at the very latest. A GPU of which only the session before tells is taken to run for a day
from the first try on, however often Syntone starts. The helper keeps a Mac awake meanwhile. Let it work; `the helper is
process …` in the log is its number, and `ps -p <number>` says whether it is there.

### 3. Release it without Syntone

Quit Syntone, then in the project's folder:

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
gpunit wants the others there.

If it ends with `JSONDecodeError`, a power cut has damaged the file with the name of the pod. Syntone goes on without it,
gpunit does not: `rm ~/Music/syntone/.gpunit/pod`, and the same commands again.

### 4. Terminate it in the console

*Stop* is not enough: a stopped pod stays in the list. Then start Syntone once more, so that it sees that nothing is rented.

### After a crash

After one of Syntone or of the whole computer, the next `make start` asks for the release first. Then Make says *Syntone
was quit* and *Syntone ended without releasing the GPU*, with the number of tracks that were kept. The cost there is the
most that it can have been, as nobody knows when the GPU went: the bill has the real one.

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

The RunPod key is in none of them, and neither is the secret of a rental. The terminal has the link that lets a browser rent:
leave out the line `Open Syntone:` when you show it to somebody.

## When RunPod refuses a request

RunPod refuses every request that it does not take in the same way, and only its words tell why: the log has them, as
`create on 'NVIDIA RTX A4500' returned HTTP 400: …`. Which words it has was not collected. So Syntone goes by these rules,
and hides no refusal of a GPU that the prices call free:

- **It stays**, when the words speak of the balance, a limit, the image and the like. Make says *No GPU can be rented: RunPod
  refused the request for the NVIDIA RTX A4500, which its prices call free: …*, and a session ends with that when its first
  request is refused.
- **It is about stock**, when they speak of that, as in *There are no instances currently available*. Then Syntone waits.
  When that comes for a GPU that the prices call free 3 times in a row, Make shows RunPod's words.
- **Nobody can tell**, when they are others, or speak of both, as in *No instances are currently available at or below your
  maximum price*. Syntone waits, and Make shows them from the first time on. When the prices say that the GPU is taken, words
  that speak of neither count as *no stock*.

Waiting costs nothing, and goes on until there is a GPU or you press *Give up*: read what Make shows under *The last try
failed*. The words of the first two rules are `TO_STAY` and `ABOUT_STOCK` in `src/syntone/gpu/runpod/provider.py`; a word
that was missing there belongs to one of them.

## Not tried yet

- **A GPU that has to end by itself**: *Stop now*, quitting, and a computer that is gone. The
  [plan of iteration 9](../.factory/iterations/09-test-together.md#the-four-rentals) has the four rentals that will try this.
- **RunPod's own stop time**, the field `stopAt`. RunPod accepts it; whether it stops a GPU was not seen:
  [below](#not-known-yet).
- **The image that asks for the secret of a rental.** Both sessions were made with the one before it. Should the two not
  agree, Make says *The GPU refuses what Syntone asks of it*, or *The GPU failed: the program on it has ended:
  SYNTONE_SECRET is not set*. Either ends the session before the first track, and the GPU is given back.
- **The three dearer GPUs.** They have the memory, and a driver as new as the image needs is asked for with each.
- **A start of more than 10 minutes.** gpunit gives such a GPU back, and Make says that the GPU failed. `WAITING` in
  `src/syntone/gpu/runpod/money.py` is the number; with a higher one every limit gives a little less time.
- **Renting from Linux.** The code is the same, and its tests run there.

## Not known yet

Two things that only a real rental shows; the [same plan](../.factory/iterations/09-test-together.md#the-two-trials) says
how each is to be tried. Until they are seen, a small balance at RunPod with its automatic top-up off is the guard: the
balance is the most that any of it can cost.

### Whether RunPod keeps its own stop time

Each request for a GPU has the field `stopAt`: the time of day by which RunPod is to stop the GPU. RunPod accepts it.
Nobody has seen it stop one. It is a time of day that your computer counts. So while its clock is more than 2 minutes from
RunPod's, Make rents nothing and says to set the clock right.

`stopAt` is the only guard when your computer is off, asleep or without a network, and the GPU does not stop itself in time
either:

- **Our image runs late or never**, as when RunPod's pull of it hangs. The GPU's own stop time counts only once the image
  runs, and the limit has room for about 12 minutes until then.
- **The machine at RunPod starts anew.** The GPU's own stop time then counts from the start again.
- **RunPod does not carry out the stop** that the GPU asks for. No rental [has shown that stop](#what-happens) yet.

**If RunPod does not keep `stopAt` then, the GPU costs its hourly price** until it stops itself after all, until your
computer is awake and Syntone releases it, or until the balance is spent. No limit bounds that.

### What a stopped GPU costs

A GPU that has stopped itself is not deleted. It stays in RunPod's list, with its disk of 30 GB, until Syntone deletes it.
gpunit's own documents say that the disk of a stopped pod is billed until the pod is deleted. Nobody has looked at a bill
for it.

It matters when nobody deletes the GPU for long. Syntone tries for as long as it runs, every 5 minutes at least while the
computer is awake. When it does not run, only the next `make start` does; the Mac app never does. Billed as while the GPU
runs, the disk is $0.0045 an hour: about 4 cents in 10 hours, and $3.00 in a month.

## Building the image again

**Only for the maintainer.** You need none of this to rent: the image that `src/syntone/gpu/runpod/image.txt` pins is
public. To build and publish it takes the right to write to this repository on GitHub and to its package,
`ghcr.io/alxb1t/syntone`. In a fork with an image of its own that name has to change wherever it is written:
`git grep alxb1t/syntone` finds it.

It is needed after a change in `image/`: `make check` is red until the new image is pinned. It costs nothing, and needs `gh`,
signed in to GitHub.

```sh
git push
make image      # GitHub builds, tries and publishes it, in about half an hour
make pin        # once that run is green: writes the new digest into image.txt
```

Then run `make check`, and commit `src/syntone/gpu/runpod/image.txt`.
