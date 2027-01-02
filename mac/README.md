# The Mac app

`make mac` builds it and opens it, `make check-mac` checks it: [README.md](../README.md). It wants macOS 27 and Xcode.

## In Applications

`make install-mac` builds it and puts it into `/Applications`, and `make install-mac TO=~/somewhere` into another folder, which
has to be there. An older copy in that folder is replaced; if it runs it is asked to end first, saves what was pressed last,
and is not opened again. No other copy is touched, nor another app of the same name. If no app is there after a `kill -9` or a
power cut, the older one is in the hidden folder `.syntone.…` beside it, and `make install-mac` again puts in the new one.

## In the menu bar

The three bars in the menu bar are all there is of the app: no Dock icon, and no other window. A click on them opens the
player, and a second click, a click elsewhere, Esc or Cmd-W closes it. The music goes on. Opening the app in Applications shows the
player too, also when it runs already: another copy of it then ends by itself, for one copy at most plays a library
(`OnlyCopy`). For that it keeps a small file for each library in `~/Library/Application Support/syntone`.

The chip under the name of the track says how strong the pulse is, and the keys 1 to 4 set it, for all tracks of that mood.
A click on the chip takes the next strength, and VoiceOver can step it up and down.

The list button beside the name of the track, and the key T, show the tracks of what is played. A click on one of them
plays it at once, and the others follow as ever. The arrows and Return do the same, and Esc closes the list.

The button at the bottom right and Cmd-Q quit it, once what was pressed last is saved. Started again while it waits for that,
it stays. Opened later, it shows the last track, paused, and goes on where it stopped; also after a crash, then at most 10 seconds
earlier.

It does not start by itself when you log in. macOS can do that: *Open at Login* in the settings, under *Login Items*. Then the
player stays closed until it is wanted.

## The icon

`make mac-icon` makes it in all sizes from the two drawings in `docs/design/icon/`, with Chrome. They are in git, in
`bundle/Assets.xcassets`, so that the build needs no Chrome, and `make check-mac` fails when they are not as the drawings. The
corners, the margin and the shadow are not in them: macOS adds those.

## Pictures of the window

`make mac-pictures` draws the window in each of its states to `mac/.build/pictures/`, 800 × 1200 pixels each. It is the real
window with the sample data of the design, opened where nobody sees it: nothing sounds, and no permission is asked for. The picture
is what the views draw into it, not what the screen shows, so it does not have the blur of the glass, for the material is drawn as
a plain tint, nor the shadow of the window.

`menu-bar-item.png` is the image of the menu bar, on a light one and on a dark one, at rest and pressed. Those named
`contrast-…` are the window with Increase Contrast. The window is told so: no setting of the Mac is changed.

The drawn background stands at the first moment of its motion.

The picture of the Mac app in the [README](../README.md) is `playing.png` of these, kept in git as
`docs/pictures/mac-player.png`. After a change of the window's looks, `make mac-readme-picture` draws all of them and copies that
one there. Look at it, and see that the README's words for it still hold. `make check` does not compare it.

## What it costs

`make mac-cost` plays a library of its own at volume 0 for a minute in each of four states, which take turns, and prints what
the app and the window server take of one core of the processor and of the GPU, in %: the mean of the pieces of each state for
the app, and for the rest the middle one.

The last line is `PASS`, or it fails and says what was above the limit for the app: 5 % while it plays, 0.5 % while it is
paused, and 0.5 % more with its window seen than with it closed (`Sources/cost/Limit.swift`). The last quarter of the time is held
to it by itself too, so that nothing grows. `MINUTES=20 make mac-cost` plays for an hour in all, and takes about 105 minutes.

It keeps the display awake for as long as it runs, but a locked screen or a closed lid still hides the window. What was not in
its state from its beginning to its end is not counted, nor is a piece in which the Mac slept: it looks each second. *pieces*
says how many were counted, and with fewer than three quarters of them, of the whole time or of its last quarter, it fails too.
Only *covered* may have none: it needs windows of other apps over it.

The window is the real one and in front, or macOS would not draw it, but so faint that nobody sees it, and the mouse goes
through it. It counts as drifting whatever is set for Reduce Motion. `MINUTES=0.2 make mac-cost` is shorter; the last table
is in `mac/.build/cost.txt`.

What the window server takes is of all windows on the screen, so only the difference between two states says something, and
only on a Mac that is left alone meanwhile: over an app that is drawing itself the faint window is drawn again with it.

## An hour of playing

`make mac-hour` shows that the sound holds for an hour while the Mac is busy, and that the memory stays as it is. It is
for before a merge that changes `Sources/SyntoneKit/Sound/`; `make check-mac` does not run it, for the time it takes.

It makes a library of 12 tracks in a temporary folder and plays them with the app's own code, on the loudspeakers that the
Mac plays to, at volume 0: nothing is heard, and all is computed as ever. Tracks go over into each other by themselves
and by presses of Next, with pauses between. Meanwhile it keeps all but 4 cores busy, and the disk. It works on a copy of
its program, so building meanwhile does it no harm, and it cleans up however it ends; Ctrl-C stops it.

`MINUTES=5 make mac-hour` is a shorter one. Each minute it prints a line, also into `mac/.build/hour.txt` (`HOUR_LOG`
names another file), and the last one is `PASS`, or `FAIL` with the reasons:

| | what makes it fail |
|---|---|
| missed | frames that were not read from the disk in time |
| holes | frames in which it played and had no track |
| the clock on the wall | less sound was asked for than it was to play, without the pauses: over 0.1 s, and 0.36 s more in an hour, for the loudspeakers have a clock of their own |
| by itself | nobody pressed anything, and it paused though its loudspeakers are still there, or the engine stopped and started again on the same ones |
| too long, skipped, overloads | a piece of sound that was made too slowly; the loudspeakers went on without one, as they tell or as macOS does |
| tracks in memory | more than 4 at once, or any after the player is gone |
| memory | the last third takes over 4 MB more than the first, after a warm-up |
| turns | a track that does not begin, stands still, cannot be played, or is left out of a round |

Headphones that are switched off meanwhile are no fault: it pauses, as the app has to, and goes on without them. Nor are
other loudspeakers that are chosen: it plays on there. The program asks macOS itself for both. The lid has to stay open,
and `leaks`, `heap` or a debugger stop the program for a moment, which it counts as skipped. `FAULT=` with `hole`,
`leak`, `pause` or `gap` makes up a fault, to see that it is found.
