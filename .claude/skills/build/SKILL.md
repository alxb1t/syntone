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

**The hand-off.** Every sub-agent is a new general-purpose agent, started in the foreground, one at a time. It knows
only its brief: name the branch, the plan's path, the run folder, and what it must send back. When it returns, look for
yourself: `git status` is clean, `git log` shows its commits, `make check` is green. Then push the branch.

## 1. Start

1. Find the plan: `.factory/iterations/<NN>-*.md`, `NN` with two digits. Read it whole, and `AGENTS.md`.
2. `git fetch origin`. For each iteration the plan needs on `main`, `git log origin/main --grep '^iteration <NN>:'` finds
   its merge. One is missing: stuck.
3. The branch is `iteration/<NN>-<slug>`, the plan's file name without `.md`, from `origin/main`. When it is on `origin`
   already, an earlier run was cut off: check it out and go on from its last commit.
4. The run folder is `.factory/.runs/<NN>-<slug>/`. Git ignores it.
5. Check the plan's facts and its decisions against `main`. A fact that moved is noted in the run folder, and you go by
   what `main` says. A decision marked *operator* that can no longer hold: stuck.

**Done when** the branch is checked out and every needed iteration is found on `main`.

## 2. Phases

Write `phases.md` in the run folder. A **phase** is a slice that works by itself and ends green: something can be run,
seen or called at its end that could not before. Two to six are usual; the first goes through all the layers thinly.

For each phase: its goal in a line, the rows of *What is made* and the points of *Done when* it covers, the first tests to
write, and the files or folders it touches.

**Done when** every row and every point of the plan is in exactly one phase. Points marked *By the operator* go in a list
of their own, for the report.

## 3. Build, once per phase

Start a **builder** with this brief:

> Build phase <n> of `<run folder>/phases.md`. Read `AGENTS.md`, the plan `<path>`, and the phase. For a screen, render its
> frame as `docs/design/README.md` says and look at it.
> Work test first, one behaviour at a time: a failing test, the code that makes it pass, then tidy. Test through the
> interface a user or caller has. Finish with the formatter, the linter and `make check`, all green, and for a screen a
> picture of yours beside the frame.
> Commit as you go, each message `<NN>: <what now works>`. Leave the tree clean.
> Build only this phase. Send back: what now works, which *Done when* points a named test proves, anything the next phase
> must know, and anything you could not do.

Not green, or points unproven: start a new builder with the failing output and what is missing. After the second try on
the same phase: stuck. Write what the next phase must know under that phase in `phases.md`.

**Done when** every phase is green and pushed.

## 4. Simplify

Start a **simplifier**:

> On branch `<branch>`, run the `/simplify` skill on the changes `origin/main...HEAD` and apply what makes the code
> simpler without changing what it does. Tests keep their meaning. Finish with `make check` green, and commit as
> `<NN>: simplify`. Send back what you changed in a few lines.

## 5. Review

Start a **reviewer**. It has seen none of the work, and it changes no code:

> On branch `<branch>`, review `origin/main...HEAD` twice. First run the `/code-review` skill as
> `/code-review high origin/main...HEAD`, without `--fix`. Then read the plan `<path>` and check each point of *Done when*
> and each decision against the code and the tests: is it met, and does a test prove it?
> Write `<run folder>/review.md`: each finding with its file and line, what goes wrong and when, and how sure you are; the
> worst first. Then the *Done when* points with the test that proves each, or "unproven". Send back the number of
> findings and the unproven points.

## 6. Fix

With findings or unproven points, start a **fixer**:

> On branch `<branch>`, work through `<run folder>/review.md`. Check each finding against the code yourself. A real one:
> write the test that shows it, see it fail, fix it. One that is wrong or not worth it: leave the code, and write the
> reason beside it in the file. Prove each unproven point with a test. Finish with `make check` green, and commit as
> `<NN>: <what is fixed>`. Send back what you fixed and what you refused, with the reasons.

**Done when** every finding is fixed or refused with a reason, and every point is proven or on the operator's list.

## 7. Merge

Other iterations may reach `main` while you work.

1. `git fetch origin`, then merge `origin/main` into the branch. In a conflict keep what both sides meant; read the other
   iteration's plan to know it. Both cannot hold: stuck.
2. `make check` green, then push the branch.
3. When the repo has a GitHub workflow, wait for its run on this commit, in the background:
   `gh api "repos/{owner}/{repo}/commits/<sha>/check-runs"`. Red: read its log and fix the cause through a new fixer.
4. Merge and push:
   ```
   git switch main && git pull --ff-only
   git merge --no-ff <branch> -m "iteration <NN>: <the plan's title>"
   git push origin main
   ```
   The push is refused because `main` moved: `git reset --hard origin/main` on `main`, and start this step again.

**Done when** `origin/main` holds the merge commit.

## 8. Report

One screen, for a person who did not watch:

- what now works, and how to see it, as a command;
- what is left to the operator: the points on their list;
- findings refused, with the reason;
- what surprised you and matters to a later iteration. When a later plan is wrong because of it, say which line.

## Stuck

Stop only for what the operator must decide or do: a decision that cannot hold, a missing iteration, two failed tries at
one phase, access you lack. Then:

1. commit what is sound, and push the branch; `main` stays as it is;
2. report what is done, where it stopped, what you tried with the output, and the one question to answer.
