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
