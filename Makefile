# `make start` builds the web app and starts Syntone. SYNTONE_FOLDER is another music folder than
# ~/Music/syntone, SYNTONE_PORT another port than 8787.
#
# `make practice` starts it with a pretend GPU, in a music folder of its own beside the real one:
# ~/Music/syntone-practice. Nothing there costs money.
#
# `make check` is the one answer to "is it done". Its steps run in this order, stop at the first red
# one, and change no file in git. A new check is a new target here, added to CHECKS: the quick ones
# come first, the slowest last.
CHECKS := lock web-lock format lint types \
	web-packages web-format web-lint web-types web-tests web-build web-browser tests

NPM := npm --prefix web

.PHONY: start practice sample check $(CHECKS)
.NOTPARALLEL:

start: web-packages web-build
	uv run --locked syntone start

practice: export SYNTONE_PRACTICE := 1
practice: start

# The sample library, for tests: `sample/library.sql` is in git, the rest is made where it is needed.
sample:
	rm -rf sample/library sample/syntone.db*
	uv run --locked syntone sample sample

check: $(CHECKS)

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
