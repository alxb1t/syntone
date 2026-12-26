#!/bin/sh
# An hour of playing while the Mac is busy: `make mac-hour`. mac/README.md says what it is and how to
# read what it prints.
set -eu
cd "$(dirname "$0")/.."

log=${HOUR_LOG:-mac/.build/hour.txt}
swift build --package-path mac --configuration release --product hour
folder=$(mktemp -d)
run=
# However it ends, nothing stays behind: neither the tracks nor the load, which ends with the run.
end() {
	[ -z "$run" ] || kill "$run" 2>/dev/null || true
	[ -z "$run" ] || wait "$run" 2>/dev/null || true
	rm -rf "$folder"
}
trap end EXIT
trap 'exit 130' INT TERM HUP

# A copy of its own, so that a build meanwhile changes nothing.
install "$(swift build --package-path mac --configuration release --show-bin-path)/hour" "$folder/hour"
cp sample/library.sql "$folder"
"$folder/hour" --make --folder "$folder" --minutes "${MINUTES:-60}"
"$folder/hour" --folder "$folder" --log "$log" --minutes "${MINUTES:-60}" --fault "${FAULT:-}" &
run=$!
caffeinate -i -w "$run" &
code=0
wait "$run" || code=$?
run=
exit "$code"
