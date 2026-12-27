#!/bin/sh
# What the app costs this Mac: `make mac-cost`. mac/README.md says how to read what it prints, and what makes
# it fail.
set -eu
set -o pipefail
cd "$(dirname "$0")/.."

swift build --package-path mac --configuration release --product hour
swift build --package-path mac --configuration release --product cost
built=$(swift build --package-path mac --configuration release --show-bin-path)
folder=$(mktemp -d)
trap 'rm -rf "$folder"' EXIT
trap 'exit 130' INT TERM HUP

cp sample/library.sql "$folder"
"$built/hour" --make --folder "$folder" --minutes 15
# While the display sleeps the window counts as not seen. This holds for as long as the program runs.
caffeinate -d -i "$built/cost" "$folder/music" "${MINUTES:-1}" | tee mac/.build/cost.txt
