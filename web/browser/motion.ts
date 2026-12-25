import type { Page } from '@playwright/test';

/**
 * Holds the background at the start of its sway, as the frame has it when it opens, and all fades at this time, in
 * milliseconds, or ends them. Says how long each fade is.
 */
export const holdAt = (page: Page, time: number | 'the end') =>
  page.evaluate((time) => {
    const isSway = ({ effect }: Animation) => effect?.getTiming().iterations === Infinity;
    const all = document.getAnimations();
    const fades = all.filter((animation) => !isSway(animation));
    for (const animation of all) {
      if (time === 'the end' && !isSway(animation)) {
        animation.finish();
      } else {
        animation.pause();
        animation.currentTime = isSway(animation) ? 0 : Number(time);
      }
    }
    return fades.map(({ effect }) => effect?.getComputedTiming().duration);
  }, time);

/** Ends the fades. */
export const settle = (page: Page) => holdAt(page, 'the end');
