import { expect, type Page } from '@playwright/test';

import { test } from './app';
import {
  audioOf,
  bar,
  blocksOf,
  BOTH,
  CLICK,
  comesTo,
  control,
  fadeOf,
  give,
  hears,
  largestStep,
  LEFT,
  longestSilence,
  open,
  press,
  RIGHT,
  type Tone,
  track,
} from './music';

/** The library has these now, and the page is seen again. */
async function come(page: Page, tones: Tone[]) {
  await give(page, tones);
  const answer = page.waitForResponse('/api/player');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await answer;
}

test('new tracks do not disturb the sound, nor the next track, and play in this round', async ({
  page,
}) => {
  const left = { ...LEFT, length: 8 };
  await open(page, [left, RIGHT]);
  const next = page.waitForResponse(audioOf(RIGHT));
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await next;
  const asked: string[] = [];
  page.on('request', (request) => asked.push(new URL(request.url()).pathname));

  // First among them: without chance that is the one the shuffle takes.
  await come(page, [BOTH, left, RIGHT]);
  await expect(control(page)).toHaveText('Everything 3 tracks');
  await expect(track(page)).toHaveText('left');
  await comesTo(page, 9);
  await expect(track(page)).toHaveText('right');
  await hears(page, 0, 0.5);
  // The one that was there and the next one were not fetched again.
  expect(asked.filter((address) => address.endsWith('audio'))).toEqual([audioOf(BOTH)]);
  const blocks = await blocksOf(page);
  expect(longestSilence(blocks)).toBeLessThan(0.01);
  expect(largestStep(blocks)).toBeLessThan(CLICK);
  const from = blocks.findIndex(({ left }) => left > 0.499);
  const fading = blocks.findIndex(({ right }) => right > 0.001);
  expect(Math.min(...blocks.slice(from, fading).map(({ leftLow }) => leftLow))).toBeGreaterThan(
    0.49,
  );

  await press(page, 'Next');
  await expect(track(page)).toHaveText('both');
  await hears(page, 0.3, 0.3);
});

test('a track that comes while the only one plays is the next one, without a gap or a click', async ({
  page,
}) => {
  const left = { ...LEFT, length: 14 };
  await open(page, [left]);
  await press(page, 'Play');
  await hears(page, 0.5, 0);

  const right = page.waitForResponse(audioOf(RIGHT));
  await come(page, [left, RIGHT, BOTH]);
  await right;
  await comesTo(page, 15);
  const blocks = await blocksOf(page);
  // At the first end of left, which was to play again.
  expect(blocks.find(({ right }) => right > 0)?.time).toBeCloseTo(10, 0);
  await expect(track(page)).toHaveText('right');
  await hears(page, 0, 0.5);
  expect(longestSilence(blocks)).toBeLessThan(0.01);
  expect(largestStep(blocks)).toBeLessThan(CLICK);
  expect(fadeOf(blocks)).toBeCloseTo(4, 0);

  await press(page, 'Next');
  await expect(track(page)).toHaveText('both');
  await press(page, 'Next');
  await expect(track(page)).toHaveText('left');
});

test('a next turn that sounds already stays when a track comes, however late the browser says so', async ({
  page,
}) => {
  // The player's timers never call it: only the clock says that the next turn has begun.
  await page.addInitScript(() => {
    Object.defineProperty(ConstantSourceNode.prototype, 'onended', { set: () => undefined });
  });
  const left = { ...LEFT, length: 10 };
  await open(page, [left]);
  await press(page, 'Play');
  await comesTo(page, 7); // the next turn has begun at 6, and the one after it begins at 12
  await come(page, [left, RIGHT]);
  await comesTo(page, 13);
  const blocks = await blocksOf(page);
  expect(blocks.find(({ right }) => right > 0)?.time).toBeCloseTo(12, 0);
  expect(largestStep(blocks)).toBeLessThan(CLICK);
});

test('a track that comes for a selection without one is there, paused, and Play plays it', async ({
  page,
}) => {
  await give(page, [LEFT], { mood: 'Steady' });
  await page.goto('/make');
  await expect(bar(page)).toContainText('Nothing in Steady');
  await come(page, [{ ...RIGHT, mood: 'Steady' }, LEFT]);
  await expect(bar(page)).toContainText('right');
  await press(page, 'Play');
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
});
