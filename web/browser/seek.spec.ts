import { expect, type Page } from '@playwright/test';

import { test } from './app';
import {
  bar,
  blocksOf,
  CLICK,
  give,
  hears,
  largestStep,
  LEFT,
  noChance,
  press,
  record,
  RIGHT,
  type Tone,
} from './music';

/** On the left until 0:40, and on the right from there on. */
const LONG: Tone = {
  name: 'long',
  level: [0.5, 0],
  later: { from: 40, level: [0, 0.5] },
  length: 100,
};

const position = (page: Page) => page.getByRole('slider', { name: 'Position in long' });

for (const address of ['/listen', '/library']) {
  test(`on ${address} the track goes on from the place that is sought, without a click`, async ({
    page,
  }) => {
    await noChance(page);
    await record(page);
    await give(page, [LONG, RIGHT]);
    await page.goto(address);
    await press(page, 'Play');
    await hears(page, 0.5, 0);

    await position(page).fill('60');
    await hears(page, 0, 0.5);
    await expect(position(page)).toHaveAttribute('aria-valuetext', /^1:0\d of 1:40$/);
    await position(page).fill('10');
    await hears(page, 0.5, 0);
    expect(largestStep(await blocksOf(page))).toBeLessThan(CLICK);
  });
}

test('sought while paused, Play begins there', async ({ page }) => {
  await noChance(page);
  await record(page);
  await give(page, [LONG, LEFT]);
  await page.goto('/library');
  await position(page).fill('60');
  await expect(position(page)).toHaveAttribute('aria-valuetext', '1:00 of 1:40');
  await expect(bar(page).getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await press(page, 'Play');
  await hears(page, 0, 0.5);
});
