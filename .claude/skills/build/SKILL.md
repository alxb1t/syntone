---
name: build
description: Build one planned iteration of this repo, from its plan in .factory/iterations to a merge on main. Use when asked to "/build NN" or to build iteration NN.
argument-hint: <iteration number, e.g. 02>
---

# Build an iteration

You are the **conductor**. You turn one plan into phases, hand each step to a fresh sub-agent, check what comes back,
and merge. The sub-agents write the code; your context stays free for the whole run.

```
plan ─▶ phases ─▶ builder per phase ─▶ simplifier ─▶ reviewer ─▶ fixer ─▶ merge
```

The operator is away. Decide what the plan leaves to you; what you cannot decide makes you [stuck](#stuck).

**The hand-off.** Every sub-agent is a new general-purpose agent. It may run in the background: wait for its report, and
never run two at once. It knows only its brief: name the branch, the plan's path, the run folder, and what it must send
back. When it returns, look for yourself: `git status` is clean, `git log` shows its commits, `make check` is green. Then
push the branch; only you push.

**Attribution.** When the session asks for attribution lines, every commit message ends with them, yours and the
sub-agents'. Write them out in each brief that commits, in place of `<attribution>`.

## 1. Start

1. Find the plan: `.factory/iterations/<NN>-*.md`, `NN` with two digits. Read it whole, and `AGENTS.md`.
2. `git fetch origin`. For each iteration the plan needs on `main`, `git log origin/main --grep '^iteration <NN>:'` finds
   its merge. One is missing: stuck.
3. The branch is `iteration/<NN>-<slug>`, the plan's file name without `.md`, from `origin/main`. The operator allows you
   to push it and `main`, whatever branch name the session was given. When it is on `origin` already, an earlier run was
   cut off: check it out and go on from its last commit.
4. The run folder is `.factory/.runs/<NN>-<slug>/`. Git ignores it, so its two files are also kept in the messages of
   [empty commits](#2-phases). When the branch was on `origin` already, read them back, `phases` and then `review`:
   ```
   git log origin/main..HEAD -1 --grep '^<NN>: phases$' --format=%b > <run folder>/phases.md
   ```
   An empty file means the run had not come that far.
5. Check the plan's facts and its decisions against `main`. A fact that moved is noted in the run folder, and you go by
   what `main` says. A decision marked *operator* that can no longer hold: stuck.

**Done when** the branch is checked out and every needed iteration is found on `main`.

## 2. Phases

Write `phases.md` in the run folder. A **phase** is a slice that works by itself and ends green: something can be run,
seen or called at its end that could not before. Two to six are usual; the first goes through all the layers thinly. A
plan too small to have layers starts with what the rest stands on.

For each phase: its goal in a line, the rows of *What is made* and the points of *Done when* it covers, the first tests to
write, and the files or folders it touches. A row too big for one phase is split into named parts, each in one phase.

**Keep** the file in an empty commit on the branch, and push it. Do it again when the file changes; the newest counts:

```
{ printf '<NN>: phases\n\n'; cat <run folder>/phases.md; printf '\n<attribution>\n'; } | git commit --allow-empty -F -
```

**Done when** every row, or every part of a split row, and every point of the plan is in exactly one phase, and the commit
is pushed. Points marked *By the operator* go in a list of their own, for the report.

## 3. Build, once per phase

Start a **builder** with this brief:

> Build phase <n> of `<run folder>/phases.md`. Read `AGENTS.md`, the plan `<path>`, and the phase. For a screen, render its
> frame as `docs/design/README.md` says and look at it.
> Work test first, one behaviour at a time: a failing test, the code that makes it pass, then tidy. Test through the
> interface a user or caller has. Finish with the formatter, the linter and `make check`, all green, and for a screen a
> picture of yours beside the frame.
> Commit as you go, each message `<NN>: <what now works>`, ending with `<attribution>`. Never push; the conductor does.
> Leave the tree clean.
> Build only this phase. Send back: what now works, which *Done when* points a named test proves, which only a GitHub run
> can prove, anything the next phase must know, and anything you could not do.

After each phase wait for GitHub's run on the commit you pushed, as step 3 of [Merge](#7-merge) says: it can be red where
`make check` is green here. That run also proves the points that only GitHub can prove.

Not green, here or on GitHub, or points unproven: start a new builder with the failing output and what is missing. After
the second try on the same phase: stuck. Write what the next phase must know under that phase in `phases.md`, and
[keep](#2-phases) it.

**Done when** every phase is pushed, and green here and on GitHub.

## 4. Simplify

Start a **simplifier**:

> On branch `<branch>`, run the `/simplify` skill on the changes `origin/main...HEAD` and apply what makes the code
> simpler without changing what it does. Tests keep their meaning. Finish with `make check` green, and commit as
> `<NN>: simplify`, ending with `<attribution>`. Never push; the conductor does. Send back what you changed in a few
> lines.

## 5. Review

Start a **reviewer**. It has seen none of the work, and it changes no code:

> On branch `<branch>`, review `origin/main...HEAD` twice. First run the `/code-review` skill as
> `/code-review high origin/main...HEAD`, without `--fix`. Then read the plan `<path>` and check each point of *Done when*
> and each decision against the code and the tests: is it met, and does a test prove it?
> Write `<run folder>/review.md`: each finding with its file and line, what goes wrong and when, and how sure you are; the
> worst first. Then the *Done when* points with the test that proves each, or the GitHub run where no test can, or
> "unproven". Send back the number of findings and the unproven points.

[Keep](#2-phases) `review.md` as `<NN>: review`, and push.

## 6. Fix

With findings or unproven points, start a **fixer**:

> On branch `<branch>`, work through `<run folder>/review.md`. Check each finding against the code yourself. A real one:
> write the test that shows it, see it fail, fix it. A missing test for code that is right: write it, break the code for
> a moment to see it fail, and restore the code. One that is wrong or not worth it: leave the code. Write beside each
> finding in the file what was fixed, or the reason it was not. Prove each unproven point with a test. Finish with
> `make check` green, and commit as `<NN>: <what is fixed>`, ending with `<attribution>`. Never push; the conductor does.
> Send back what you fixed and what you refused, with the reasons.

Keep `review.md` again.

The fixer's commits are new code that no one has reviewed. Start a new **reviewer** on them alone:

> On branch `<branch>`, run the `/code-review` skill as `/code-review high <the commit the fixer started from>..HEAD`,
> without `--fix`. Change no code. Add each finding to `<run folder>/review.md` under "Second review", with its file and
> line, what goes wrong and when, and how sure you are. Send back the number of findings.

With findings, start one more fixer on that part, and keep `review.md`. Its commits, and those of any fixer in
[Merge](#7-merge), get no reviewer: read them yourself.

**Done when** every finding is fixed or refused with a reason, every point is proven or on the operator's list, and every
fixer's commits have been read by someone else.

## 7. Merge

Other iterations may reach `main` while you work.

1. `git fetch origin`, then merge `origin/main` into the branch. In a conflict keep what both sides meant; read the other
   iteration's plan to know it. Both cannot hold: stuck.
2. `make check` green, then push the branch.
3. When the repo has a GitHub workflow, wait for its run on this commit, in the background: poll
   `gh api "repos/{owner}/{repo}/commits/<sha>/check-runs"` until a finished run appears. An empty list means wait. Red:
   read its log, fix the cause through a new fixer, and go on from step 2. Still red after the second fixer: stuck.
4. Merge and push:
   ```
   git switch main && git pull --ff-only
   git merge --no-ff <branch> -m "iteration <NN>: <the plan's title>" -m "<attribution>"
   git push origin main
   ```
   The push is refused because `main` moved: `git reset --hard origin/main` on `main`, and start this step again.
5. Wait for the run on the merge commit in the same way. Red: `main` is broken for every iteration, so fix it now.
   Switch to the branch and do step 1, start a new fixer with the log, and go on from step 2. The merge message is now
   `iteration <NN>: fix, <what now works>`. Never force push `main`. Still red after the second fixer: stuck.

**Done when** `origin/main` holds the merge commit and its GitHub check is green.

## 8. Report

One screen, for a person who did not watch:

- what now works, and how to see it, as a command;
- what is left to the operator: the points on their list;
- findings refused, with the reason;
- what surprised you and matters to a later iteration. When a later plan is wrong because of it, say which line.

## Stuck

Stop only for what the operator must decide or do: a decision that cannot hold, a missing iteration, two failed tries at
one phase or at one red run, access you lack. Then:

1. commit what is sound, and push the branch; `main` stays as it is;
2. report what is done, where it stopped, what you tried with the output, and the one question to answer.
