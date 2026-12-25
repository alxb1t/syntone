# `make start` builds the web app and starts Syntone. SYNTONE_FOLDER is another music folder than
# ~/Music/syntone, SYNTONE_PORT another port than 8787. Both can also be in the file
# `.env`, which has what is needed to rent a GPU: docs/gpu.md. No other command reads it, but for:
#
# `make practice` starts it with a pretend GPU, in a music folder of its own beside the real one:
# ~/Music/syntone-practice. Nothing there costs money, whatever is in `.env`.
#
# `make check` is the one answer to "is it done". Its steps run in this order, stop at the first red
# one, and change no file in git. A new check is a new target here, added to CHECKS: the quick ones
# come first, the slowest last.
CHECKS := lock web-lock format lint types \
	web-packages web-format web-lint web-types web-tests web-build web-browser tests

NPM := npm --prefix web

.PHONY: start practice sample check image image-files pin $(CHECKS)
.NOTPARALLEL:

start: web-packages web-build
	uv run --locked syntone start --env-file .env

practice: export SYNTONE_PRACTICE := 1
practice: start

# The sample library, for tests: `sample/library.sql` is in git, the rest is made where it is needed.
sample:
	rm -rf sample/library sample/syntone.db*
	uv run --locked syntone sample sample

# The image that a rented GPU runs. GitHub builds it from this branch, as it is pushed. Once that run
# is green, `make pin` writes what it has built into the server's code.
GITHUB := repos/alxb1t/syntone

image:
	gh api -X POST $(GITHUB)/actions/workflows/image.yml/dispatches \
		-f ref="$$(git branch --show-current)"

pin:
	run=$$(gh api '$(GITHUB)/actions/workflows/image.yml/runs?status=success&per_page=1' \
		--jq '.workflow_runs[0].id') && \
	job=$$(gh api $(GITHUB)/actions/runs/$$run/jobs \
		--jq '.jobs[] | select(.name == "public") | .id') && \
	pin=$$(gh api $(GITHUB)/check-runs/$$job/annotations \
		--jq '.[].message | select(startswith("pin: ")) | ltrimstr("pin: ")') && \
	test -n "$$pin" && echo "$$pin" > src/syntone/gpu/runpod/image.txt

# A checksum of the files that the image is built from. The pin has it beside the digest.
image-files:
	@cd image && cat Dockerfile runner.py ace_step.py | shasum -a 256 | cut -c -64

check: $(CHECKS)

# No check can rent, whatever is set where it is run.
$(CHECKS): export SYNTONE_RENT := 0
$(CHECKS): export RUNPOD_API_KEY :=

lock:
	uv lock --check

web-lock:
	$(NPM) ls --package-lock-only >/dev/null

format:
	uv run --locked ruff format --check

lint:
	uv run --locked ruff check

types:
	uv run --locked ty check

# Fetched only when they are not the ones of the lock file.
web-packages:
	cmp -s web/package-lock.json web/node_modules/.fetched || \
		{ $(NPM) ci && cp web/package-lock.json web/node_modules/.fetched; }

web-format:
	$(NPM) run format

web-lint:
	$(NPM) run lint

web-types:
	$(NPM) run types

web-tests:
	$(NPM) test

web-build:
	$(NPM) run build

web-browser:
	$(NPM) run browser

# On every core. `worksteal`: a few tests take seconds, and no worker may end up with all of them.
tests:
	uv run --locked pytest -n auto --dist worksteal
