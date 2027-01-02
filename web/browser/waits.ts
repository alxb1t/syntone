/** How long a press keeps one waiting. */

import type { Locator } from '@playwright/test';

/** From the press to the frame that shows what came of it, in milliseconds. */
export const timeToShow = (control: Locator) =>
  control.evaluate(async (control) => {
    const drawn = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
    await drawn();
    const start = performance.now();
    (control as HTMLElement).click();
    await drawn();
    return performance.now() - start;
  });
