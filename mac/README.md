# The Mac app

`make mac` builds it and opens it, `make check-mac` checks it: [README.md](../README.md). It wants macOS 27 and Xcode.

## Pictures of the window

`make mac-pictures` draws the window in each of its states to `mac/.build/pictures/`, 800 × 1400 pixels each, and those that
the design has a frame of beside that frame, which Chrome draws. It is the real window with the frames' sample data, opened
where nobody sees it: nothing sounds, and no permission is asked for. The picture is what the views draw into it, not what the
screen shows, so it does not have:

- the red, yellow and green of the window's buttons, which are grey in a window that is not in front,
- the blur of the glass, for the material is drawn as a plain tint,
- the shadow and the round corners of the window.

The drawn background stands at the first moment of its motion, as the frames 01 and 02 do. Two things of the frames are not
those of the web app, which goes before them: frame 02 leaves the ground as bright as it was, and frame 03 has no rings.

## What it costs

`make mac-cost` plays a library of its own at volume 0 for a minute in each of four states, which take turns, and prints what
the app and the window server take of one core of the processor and of the GPU, in %: the middle of the pieces of each state.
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
