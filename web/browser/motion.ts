import type { Page } from '@playwright/test';

/** From here on the fade from one track to the next stops as it starts, so that none is over before a slow test looks. */
export const catchFades = (page: Page) =>
  page.addInitScript(() => {
    document.addEventListener('animationstart', () => {
      for (const animation of document.getAnimations()) {
        const isSway = animation.effect?.getTiming().iterations === Infinity;
        if (animation instanceof CSSAnimation && !isSway) animation.pause();
      }
    });
  });

/**
 * Holds the background at the start of its sway, as the frame has it when it opens, and all fades at this time, in
 * milliseconds, or ends them. Says how long each fade is.
 */
export const holdAt = (page: Page, time: number | 'the end') =>
  page.evaluate(async (time) => {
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
    // The browser runs them apart from the page. A picture taken now is to show them held.
    await Promise.allSettled(all.map(({ ready }) => ready));
    for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame);
    return fades.map(({ effect }) => effect?.getComputedTiming().duration);
  }, time);

/** Ends the fades. */
export const settle = (page: Page) => holdAt(page, 'the end');
