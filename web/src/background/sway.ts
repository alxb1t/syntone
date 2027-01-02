/**
 * The fastest that a field moves, across or down, in parts of the shorter side of the window a second: 12% of a field of
 * 1.5 times that side in 90 s, and in the middle of its way 1.724 times as fast as that, by `ease-in-out`.
 */
const FASTEST = ((0.12 * 1.5) / 90) * 1.724;
/** No field moves further than that in one step, in pixels. It is so soft that each colour stays the same, but for its rounding. */
const STEP = 0.5;

/**
 * Moves the fields in this picture along their animations, a few times a second in place of each refresh of the screen,
 * which for hours would draw much that nobody can see. Those that are paused stay where they are. What it gives back
 * ends that.
 */
export function sway(picture: HTMLElement): () => void {
  let timer: ReturnType<typeof setTimeout>;
  let last = performance.now();
  const step = () => {
    const wait = (1000 * STEP) / (FASTEST * Math.max(1, Math.min(innerWidth, innerHeight)));
    const now = performance.now();
    const time = Math.min(now - last, 2 * wait); // no leap after the computer has slept
    last = now;
    // Asked for first and moved then: each question after a move has the browser work out the styles of the page anew.
    const ways = picture
      .getAnimations({ subtree: true })
      .filter(
        ({ effect, playState }) =>
          effect?.getTiming().iterations === Infinity && playState === 'running',
      );
    for (const way of ways) {
      way.playbackRate = 0; // the browser does not move it
      way.currentTime = Number(way.currentTime) + time;
    }
    timer = setTimeout(step, wait);
  };
  step();
  return () => {
    clearTimeout(timer);
  };
}
