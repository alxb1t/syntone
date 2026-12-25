# `make check` is the one answer to "is it done". Its steps run in this order, stop at the first red
# one, and change no file. A new check is a new target here, added to CHECKS.
CHECKS := lock format lint types tests

.PHONY: check $(CHECKS)
.NOTPARALLEL:

check: $(CHECKS)

lock:
	uv lock --check

format:
	uv run --locked ruff format --check

lint:
	uv run --locked ruff check

types:
	uv run --locked ty check

tests:
	uv run --locked pytest
