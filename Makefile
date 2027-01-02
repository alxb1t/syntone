# `make start` builds the web app and starts Syntone. SYNTONE_FOLDER is another music folder than
# ~/Music/syntone, and has to be there; SYNTONE_PORT another port than 8787. Both can be in the file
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

# `make check-mac` is the same for the Mac app in `mac/`, on a Mac with Xcode. `make check` is without
# it, for GitHub runs that on Linux.
MAC_CHECKS := mac-format mac-build mac-tests

.PHONY: start practice sample check image image-files pin background-colours web-pictures $(CHECKS) mac mac-app install-mac mac-icon mac-hour mac-cost mac-pictures mac-readme-picture check-mac $(MAC_CHECKS)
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

# The colours of the drawn background that the Mac app is held to, as the web app draws them in Chrome: after a
# change of its rule. `make check` tells when they are not the same any more.
background-colours: web-packages web-build
	cd web && BACKGROUND_COLOURS=write npx playwright test background-colours

# The pictures of the web app in the README, from the sample library and the pretend GPU: after a change of its looks.
# They differ a little with each machine, so `make check` goes the same way through the pages and compares nothing.
web-pictures: web-packages web-build
	cd web && WEB_PICTURES=write npx playwright test web-pictures

# `make mac` builds the Mac app and opens it, on the same music folder as `make start`, but for one that
# only `.env` names. macOS starts an app in no folder of its own, so it is given a whole path.
# `make mac MAC_ARGS="-volume 0"` is without a sound. A copy that already plays this folder comes forward in
# its place, so quit that one first to see a change.
MAC_APP := mac/.build/Syntone.app

mac: mac-app
	folder="$$SYNTONE_FOLDER"; \
	case "$$folder" in ""|/*|"~"*) ;; *) folder="$(CURDIR)/$$folder" ;; esac; \
	open -n --env SYNTONE_FOLDER="$$folder" $(MAC_APP) $(if $(MAC_ARGS),--args $(MAC_ARGS))

# The app as macOS wants it: a folder with its Info.plist and its icon, signed for this Mac only.
mac-app:
	swift build --package-path mac --configuration release --product syntone
	mkdir -p $(MAC_APP)/Contents/MacOS $(MAC_APP)/Contents/Resources
	install -m 644 mac/bundle/Info.plist $(MAC_APP)/Contents
	xcrun actool mac/bundle/Assets.xcassets --compile $(MAC_APP)/Contents/Resources --app-icon AppIcon \
		--platform macosx --minimum-deployment-target 27.0 --warnings --errors \
		--output-partial-info-plist mac/.build/icon.plist >mac/.build/icon.txt || { cat mac/.build/icon.txt; exit 1; }
	install "$$(swift build --package-path mac --configuration release --show-bin-path)/syntone" \
		$(MAC_APP)/Contents/MacOS
	codesign --force --sign - $(MAC_APP)

# Puts the app into Applications, like any other app, also over an older copy that is there and may run:
# that one ends first. `make install-mac TO=~/somewhere` takes another folder. Only the operator puts it
# into Applications.
TO := /Applications

install-mac: mac-app
	mac/install.sh $(MAC_APP) "$(TO)"

# The icon of the app in all sizes, after a change of the drawings in docs/design/icon: Chrome draws them. They
# are in git, and `make check-mac` tells when they are not as the drawings any more.
mac-icon: mac-build
	MAC_ICON=write swift test --package-path mac --skip-build --filter IconTests

check-mac: $(MAC_CHECKS)

# The format and the lint rules, both: it changes nothing. `swift format -i -r mac` repairs the format.
mac-format:
	swift format lint --strict --recursive mac/Package.swift mac/Sources mac/Tests

mac-build:
	swift build --package-path mac --build-tests -Xswiftc -warnings-as-errors

# An hour of playing while the Mac is busy: mac/README.md. `MINUTES=5 make mac-hour` is shorter. It is no
# part of `make check-mac`, for the time that it takes.
mac-hour:
	mac/hour.sh

# What the app takes of the processor and of the GPU, playing and paused, with its window seen, covered and
# closed: mac/README.md. It fails above the limit for the processor. `MINUTES=0.2 make mac-cost` is shorter,
# and with `MINUTES=20` it plays for an hour in all.
mac-cost:
	mac/cost.sh

# The window in each of its states, as pictures beside the frames of the design: mac/README.md.
MAC_PICTURES := $(CURDIR)/mac/.build/pictures

mac-pictures: mac-build
	rm -rf $(MAC_PICTURES)
	MAC_PICTURES=$(MAC_PICTURES) swift test --package-path mac --skip-build --filter Pictures
	@echo "The pictures are in $(MAC_PICTURES)"

# The picture of the Mac app in the README, one of those: after a change of its looks.
mac-readme-picture: mac-pictures
	cp $(MAC_PICTURES)/playing.png docs/pictures/mac-player.png

# Some of them start the real server, and one opens the web app that it serves, in Chrome.
# Swift takes it for a success when something quits the tests half way, so their last line has to be there.
# Those of the real audio system play in real time and count what was missed, so they run after the others,
# alone: a Mac that is busy with all other tests may miss some.
MAC_TESTS_SAID := $(CURDIR)/mac/.build/tests.txt
MAC_TESTS_ALONE := SystemLoudspeakersTests

mac-tests: web-packages web-build
	set -o pipefail; swift test --package-path mac --skip-build --skip $(MAC_TESTS_ALONE) | tee $(MAC_TESTS_SAID)
	set -o pipefail; swift test --package-path mac --skip-build --filter $(MAC_TESTS_ALONE) | tee -a $(MAC_TESTS_SAID)
	@[ "$$(grep -c "Test run with" $(MAC_TESTS_SAID))" = 2 ] || { echo "The tests have ended before their end"; exit 1; }
