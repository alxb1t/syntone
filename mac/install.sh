#!/bin/sh
# Puts a built app into a folder: `make install-mac`. An older copy there is replaced as a whole, or stays as
# it was; when it runs it is asked to end first, which saves what was pressed last. No other copy is touched.
set -eu
[ $# = 2 ] || { echo "install.sh <app> <folder>" >&2; exit 2; }
app=$1
# Not every shell has done it by itself in `make install-mac TO=~/Applications`.
case $2 in "~"/*) folder=$HOME/${2#"~/"} ;; *) folder=$2 ;; esac
there=$folder/$(basename "$app")

fail() { echo "$1" >&2; exit 1; }
told() { plutil -extract "$1" raw "$2/Contents/Info.plist" 2>/dev/null || true; }
# The processes that run this very file, whatever they are called and wherever others like it lie.
running() { lsof -a -t -d txt "$there/Contents/MacOS/$(told CFBundleExecutable "$there")" 2>/dev/null || true; }

[ -d "$folder" ] || fail "There is no folder $folder."
if [ -e "$there" ] && [ "$(told CFBundleIdentifier "$there")" != "$(told CFBundleIdentifier "$app")" ]; then
	fail "$there is another app. It stays."
fi

# In the same folder, so that the change is one of names, and no app is ever there in part.
work=$(mktemp -d "$folder/.syntone.XXXXXX")
# However it ends, an app is there again. The older one is deleted only once the new one is.
end() {
	trap '' INT QUIT TERM HUP
	if [ -e "$work/old" ] && [ ! -e "$there" ] && ! mv "$work/old" "$there"; then
		echo "The app that was there is $work/old now, and could not be moved back." >&2
		return
	fi
	rm -rf "$work"
}
trap end EXIT
trap 'exit 130' INT QUIT TERM HUP
ditto "$app" "$work/new"

again=
if [ -e "$there" ]; then
	processes=$(running)
	[ -z "$processes" ] || again=" The one that ran there has ended: open it again."
	for process in $processes; do kill -TERM "$process" 2>/dev/null || true; done
	left=$((${PATIENCE:-15} * 10))
	while [ -n "$(running)" ]; do
		[ $left -gt 0 ] || fail "$there is running and does not end. Quit it, and try again."
		left=$((left - 1))
		sleep 0.1
	done
	mv "$there" "$work/old"
fi
mv "$work/new" "$there"
echo "Syntone $(told CFBundleShortVersionString "$there") is in $folder.$again"
