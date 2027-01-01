# Iteration 19 — The first look · from the review of 2026-12-31

**The repository is also shown to people who decide in ten minutes. The README did not say how it works, showed no picture and had
a false line. Now a stranger sees what it is, how it looks, what was hard, and how to try it safely.**

- **Where:** a cloud session, from the start, at the same time as 13 or 14, 15, 16 and 18, and as 20 on the MacBook. **Needs on `main`:** nothing that is not there.
  Iteration 13 rewrites parts of `docs/gpu.md`: row 7 is built last, after 13 is on `main` and taken in.

## What is made

| | what | why | findings |
|---|---|---|---|
| 1 | the README says what was rented and what it cost, as `docs/gpu.md` does | it said no real GPU was ever rented; two were | L1, O3 |
| 2 | pictures of the web app, made from the sample library; a place for the Mac app's, which 21 fills | there was none anywhere | L2, the web's half |
| 3 | a short part on how the system works and what was hard: the money rule, the Mac's audio core, one rule in two languages | the best work was hidden | L3 |
| 4 | a part on how it was built: what the author decided and what agents wrote | it was not stated | L4 |
| 5 | the licence: MIT | there was none | L5 |
| 6 | `make practice` comes first: the safe way to try it, without a key and without money | it was hidden behind the owner's own setup | L6 |
| 7 | `docs/gpu.md` is a guide; the owner's to-do list leaves it | the public guide was a private list | L7 |
| 8 | `.factory/` is explained in a line, and the check's state shows, with what GitHub does not check | a reader could not tell what it was | L8, L10 |
| 9 | the exact Node version | `Node 22` was too little | O6 |

## The findings

From the review of `main` at `c4fecd4`, each read twice: a reviewer found it, and a second reader tried to disprove it. The second reader's words are the check; where they correct the first, they count.

### L1 · The README says no real GPU was ever rented, and the docs say two were

`README.md:11` · medium · confirmed

- **What goes wrong:** The README says "Work in progress ... No real GPU has been rented yet". It links to docs/gpu.md, whose line 7 says two real sessions made seven tracks for $0.05 each. A reader who stops at the README believes the main feature was never proven; one who follows the link sees the README is out of date and doubts the rest. Both files are on origin/main like this.
- **The way out:** Replace the "Work in progress" paragraph with a short, true status: what works today, seven tracks made on real GPUs on 2026-12-31 for about $0.10, and what is left to try.
- **The check:** README.md:11 says "No real GPU has been rented yet"; docs/gpu.md:7 says two real sessions were made on 2026-12-31. README.md was last changed 2026-12-30. The local ref origin/main has both texts.

### O3 · README says that no real GPU has been rented yet

`README.md:11` · low · confirmed

- **What goes wrong:** docs/gpu.md:7 says that two sessions were made on real GPUs on 2026-12-31, and the estimate in estimate.ts is built on them. A reader of the README takes renting for untried.
- **The way out:** Take the sentence out, or say that it has been done and link docs/gpu.md.
- **The check:** README.md:11 says no real GPU has been rented yet; docs/gpu.md:7 says two sessions were made on real GPUs on 2026-12-31, and estimate.ts and pretend.py:43 use times from the first rental.

### L2 · There is no picture anywhere

`README.md:1` · medium · confirmed

- **What goes wrong:** The project has two designed interfaces and a drawn background for each track. The README shows none of them, and the only images in git are the app icon. docs/design/README.md:25 says "there are no screenshots" and asks the reader to render HTML with a Chrome command. In ten minutes nobody does that, so the visual work is never seen.
- **The way out:** Put two pictures under the first paragraph: the Mac panel while it plays, and Make or Listen in the web app. Use the sample library and keep the files in docs/.
- **The check:** No tracked Markdown file embeds an image; the only tracked images are the app icon's PNGs and SVGs. Small error in the finding: the quote "there are no screenshots" is at docs/design/README.md:21, not 25.

### L3 · The README does not say how the system works or what was hard

`README.md:67` · medium · confirmed

- **What goes wrong:** "How it is built" is only about the Claude Code process. Nothing in the README says that a Python server and a Swift app share one SQLite file, that a separate helper process releases the GPU when the app dies, that the spend limit becomes a stop time on the GPU, or that the Mac audio thread runs without locks. gpunit, a second repository of the same author, is not named. The reader leaves with "a music player made by an agent".
- **The way out:** Add a section "How it works" before the process: one small diagram and three or four lines, each linked to its file (src/syntone/runner.py, src/syntone/gpu/runpod/money.py, mac/Sources/SyntoneKit/Sound/Stage.swift, docs/pulse.md). Name gpunit and link it.
- **The check:** README.md has no architecture section and names neither gpunit, the helper process, the GPU's stop time nor the lock-free audio thread, all of which exist (helper.py, money.py, @_noLocks in Stage.swift, pyproject.toml:61). Partly overstated: README lines 22 and 39 do say the music folder has a database and the Mac app plays the same folder without the server.

### L4 · The author's own part in an agent-built project is not stated

`README.md:69` · medium · confirmed

- **What goes wrong:** The log has 359 commits, 260 of them on 2026-12-25, and every one has a Claude co-author line. The README explains it with half a sentence: "planned with a person first, then built by one command". Someone deciding on an interview asks what the person did, finds no answer, and may assume nothing. The answer exists, since the plans mark each decision operator or agent, but the README does not say so.
- **The way out:** Add two or three honest sentences: what the author decided, how the work was checked, and what was changed after real use. Link one good plan as the example, such as .factory/iterations/11-first-findings.md, and explain its operator and agent marks.
- **The check:** git log: 359 commits, 260 on 2026-12-25, 359 with a Claude co-author line. README.md:69 is all it says about the person's part; the operator/agent marks are only in the plans (11-first-findings.md:28-33). What a reader concludes from that is opinion.

### L5 · There is no licence

`README.md:75` · medium · confirmed

- **What goes wrong:** No LICENSE file is tracked, and neither the README, pyproject.toml nor web/package.json names a licence. The README invites people to clone and run it, but by default nobody has the right to reuse the code. A reader cannot tell a choice from an oversight.
- **The way out:** Add a LICENSE file and one line in the README, or one line that says all rights are reserved on purpose. The author has to choose. Name it in pyproject.toml too.
- **The check:** git ls-files has no LICENSE or COPYING, and "licen" is found in none of README.md, pyproject.toml and web/package.json.

### L6 · The safe way to try it is hidden behind the setup for the owner's own use

`README.md:30` · medium · confirmed

- **What goes wrong:** The first command is `make start`, which for a stranger makes ~/Music/syntone and opens an empty library. `make practice`, which shows the whole of Make for free, comes after paragraphs on ports and on Ctrl-C while a GPU is rented. The sample library, which gives something to play at once, is a clause at line 43. A visitor who follows the first command sees an empty app.
- **The way out:** Start with "Try it in two minutes": `make sample` and `SYNTONE_FOLDER=sample make start` to listen, `make practice` to make tracks. Move ports, Ctrl-C, .env and the prototype import below it or into docs/.
- **The check:** README.md:19 gives make start first, make practice is at line 30, the sample library at 43-44. __main__.py:50 creates the folder and an empty library shows "No tracks yet" (web/src/player/NoLibrary.tsx:22). A practice library starts empty too, so only the sample gives something to play at once.

### L7 · The public GPU guide is the owner's private to-do list

`docs/gpu.md:3` · medium · confirmed

- **What goes wrong:** The page opens with "For the operator at the MacBook: what to prepare, the four rentals that are left of iteration 9". Nobody outside knows the operator, the MacBook or iteration 9; the word operator is explained only in AGENTS.md. Lines 93 to 124 are a personal test session with "say the price, wait for the yes" and Wi-Fi switched off by hand. The README sends every reader here for costs and safety, and the good parts are lost between the steps.
- **The way out:** Keep setup, costs, the spend limit and "is it gone?" in docs/gpu.md, written to "you", and move "The four rentals" to the plan of iteration 9. tests/test_gpu_page.py reads this page and its rentals table, so change it in the same commit.
- **The check:** docs/gpu.md:3 opens as quoted, lines 93-124 are the operator's own test session, and README.md:37 sends readers there. It is on purpose (AGENTS.md lists it as "for the operator") and iteration 9 is linked on line 4. tests/test_gpu_page.py:91-101 needs the rentals table and the sums on lines 35-36.

### L8 · .factory/ is not explained, and an old copy of the code sits in it

`README.md:12` · low · confirmed

- **What goes wrong:** The README links to .factory/iterations/ but never says what the folder is, and there is no README inside. A reader who opens .factory/seed/ finds 15 files of the prototype, with another server and player and no note beside them, and can take it for the real code or for leftovers. tests/test_working_name.py exists only to keep the prototype's old name out of the other files, which looks odd without that story.
- **The way out:** Add a short .factory/README.md: plans here, prototype there, not part of the app. Better, once the prototype is no longer needed, delete seed/ and that test, as decision D5 of iteration 9 already plans; git history keeps them.
- **The check:** README.md never explains .factory/, there is no README inside, and seed/ has 15 tracked files. The only explanation is the table in AGENTS.md; the docstring of tests/test_working_name.py does give that test's reason. D5 in 09-test-together.md:39 plans to delete seed/, but does not mention the test.

### L10 · The check status is not visible, and the Mac app's gap is easy to misread

`README.md:61` · low · confirmed

- **What goes wrong:** The README says GitHub runs `make check` on every push but has no badge, so the reader must open the Actions tab to see whether it is green. Line 64 adds that GitHub does not run `make check-mac`, with no reason and no result of the last run, so the Swift part looks unchecked.
- **The way out:** Put the badge of check.yml under the title. Beside `make check-mac`, say why GitHub does not run it, how many tests it has and when it last passed.
- **The check:** README.md has no badge, .github/workflows/check.yml runs only make check on ubuntu, and README.md:64 gives no reason and no last result for make check-mac. It does say the check needs Xcode, which hints at the reason. Whether GitHub's last run is green was not checked.

### O6 · README asks for 'Node 22', but the project needs 22.22.2 or later

`README.md:16` · low · confirmed

- **What goes wrong:** web/package.json:6 has "node": ">=22.22.2", and web/.npmrc sets engine-strict=true. With an older Node 22 the first make start should stop at the install with an engine error. Some locked packages also refuse anything under 22.13. The install was not run.
- **The way out:** Write 'Node 22.22.2 or later'.
- **The check:** make start runs npm --prefix web ci when packages are not fetched yet, with engine-strict=true and node >=22.22.2. The installed npm's arborist (build-ideal-tree.js:192-206) checks the root package too and throws under engine-strict. Read, not run; the npm that ships with an older Node 22 was not looked at.

### L9 · The history on main is hard to skim: 73 empty commits and very long subjects

`.claude/skills/build/SKILL.md:75` · low · confirmed

- **What goes wrong:** 73 of 359 commits change no file: 44 are called "NN: phases" and 29 "NN: review". They hold the harness's notes, and the skill makes them on purpose. A reader sees "08: review" three times and opens an empty diff. 172 subjects are longer than 72 characters, up to 163, so GitHub cuts them off. The number in front is explained nowhere in the README.
- **The way out:** From now on keep a run's notes off main, for example as one file per iteration or only on its branch, and ask in the skill for subjects of at most 72 characters with the rest in the body. Say in one README line that "08:" is the iteration. Do not rewrite the published history for this.
- **The check:** Counted in git log without merges: 73 commits change no file (44 phases, 29 review, three of them "08: review"); 172 subjects exceed 72 characters, longest 163. SKILL.md:75-80 makes the empty commits on purpose; the README does not explain the number.

## Decisions

| | decision | by |
|---|---|---|
| D1 | the licence is MIT | operator |
| D2 | the words on the author's part are drafted from how the iterations were planned and built: the operator decided what is made and why, in short rounds, and agents wrote the code and the tests. The operator reads them after the merge, and what they change is one more commit | agent |
| D3 | the history is not rewritten: `main` is never force pushed (L9) | agent |
| D4 | the pictures come from the web app on the sample library; no picture of the operator's own library | agent |
| D5 | the to-do list that leaves `docs/gpu.md` goes into the plan of iteration 9, where the rentals are planned | agent |

## Done when

- `make check` is green, here and on GitHub.
- **By the operator:** the README read once as a stranger would.
