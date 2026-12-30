import { expect, type Page } from '@playwright/test';

import { test } from './app';
import {
  alter,
  blocksOf,
  give,
  hears,
  levelOf,
  longestSilence,
  noChance,
  record,
  stateOf,
  swingOf,
} from './music';

test.use({ music: 'sample' });

/** The step of the pulse that is on. */
const strengthOf = (page: Page) =>
  page.getByRole('group', { name: 'Pulse' }).getByRole('button', { pressed: true });

test('Listen opens paused, on a track of the saved selection', async ({ page }) => {
  await record(page);
  await page.goto('/listen');

  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled();
  await expect(page.getByRole('heading')).toHaveText(/^\w+ \w+$/);
  await expect(strengthOf(page)).toHaveCount(1);
  expect(await page.evaluate(() => 'recorded' in window)).toBe(false);
});

test('a track plays, its pulse follows the strength, and it pauses', async ({ page }) => {
  await record(page);
  await give(page, [{ name: 'full', level: [1, 0], length: 60 }]);
  await page.goto('/listen');
  await page.getByRole('button', { name: 'High' }).click();

  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect.poll(swingOf(page)).toEqual(['0.25', '1.00']);

  await page.getByRole('button', { name: 'Low' }).click();
  await expect.poll(swingOf(page)).toEqual(['0.70', '1.00']);
  await page.getByRole('button', { name: 'Off' }).click();
  await expect.poll(swingOf(page)).toEqual(['1.00', '1.00']);

  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  await expect.poll(stateOf(page)).toBe('suspended');
  await page.getByRole('button', { name: 'Play' }).click();
  await expect.poll(stateOf(page)).toBe('running');
});

test('each track pulses as its mood does, also while two fade into each other', async ({
  page,
}) => {
  await record(page);
  await noChance(page);
  await give(page, [
    { name: 'calm', level: [1, 0], length: 60, mood: 'Calm' },
    { name: 'driving', level: [0, 1], length: 60, mood: 'Driving' },
  ]);
  await page.goto('/listen');
  await expect(page.getByTitle('For all Calm tracks')).toBeVisible();
  await page.getByRole('button', { name: 'High' }).click();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect.poll(swingOf(page)).toEqual(['0.25', '1.00']);

  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByTitle('For all Driving tracks')).toBeVisible();
  await expect(strengthOf(page)).toHaveText('Off');
  await hears(page, 0, 1);
  const blocks = await blocksOf(page);
  const comes = blocks.findIndex(({ right }) => right > 0);
  const during = blocks.slice(
    comes,
    blocks.findIndex(({ right }) => right > 0.99),
  );
  // The one that comes has no pulse, and only gets louder; the one that leaves has its own to the end.
  expect(during.every(({ right }, i) => right >= (during[i - 1]?.right ?? 0) - 0.001)).toBe(true);
  expect(during.some(({ left }, i) => left > (during[i - 1]?.left ?? 1) + 0.01)).toBe(true);

  await page.getByRole('button', { name: 'Previous' }).click();
  await expect(strengthOf(page)).toHaveText('High');
  await expect.poll(swingOf(page)).toEqual(['0.25', '1.00']);
});

test('the pulse strength of a mood is there again after a reload', async ({ page }) => {
  await alter(page, { selection: { favourites: false, category: null, mood: 'Steady' } });
  await page.goto('/listen');
  for (const strength of ['Low', 'High']) {
    const saved = page.waitForResponse('/api/moods/Steady/pulse');
    await page.getByRole('button', { name: strength }).click();
    await saved;
    await page.reload();
    await expect(strengthOf(page)).toHaveText(strength);
  }
});

test('an empty library has nothing to play', async ({ page }) => {
  await alter(page, { tracks: [] });
  await page.goto('/listen');

  await expect(page.getByRole('button', { name: 'Play' })).toBeDisabled();
});

test('the music plays on from place to place, and from one track to the next', async ({ page }) => {
  test.slow(); // a track is played to its end
  await record(page);
  await page.goto('/listen');
  const track = page.getByRole('heading');
  const first = (await track.textContent()) ?? '';
  await page.getByRole('button', { name: 'Off' }).click();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect.poll(async () => Math.max(...(await levelOf(page)()))).toBeGreaterThan(0.01);
  for (const place of ['Library', 'Make', 'Listen']) {
    await page.getByRole('link', { name: place }).click();
    await expect(page.getByRole('main', { name: place })).toBeAttached();
  }
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();

  await expect(track).not.toHaveText(first, { timeout: 30_000 });
  const now = async () => (await blocksOf(page)).at(-1)?.time ?? NaN;
  const change = await now();
  await expect.poll(now, { timeout: 15_000 }).toBeGreaterThan(change + 4.5); // the fade is over
  expect(longestSilence(await blocksOf(page))).toBeLessThan(0.05);
});

test('a library that could not be read at first is there a moment later', async ({ page }) => {
  let isAway = true;
  await page.route('/api/player', (route) =>
    isAway ? route.fulfill({ status: 500 }) : route.continue(),
  );
  await page.goto('/listen');
  await expect(page.getByText('The library cannot be read. Trying again.')).toBeVisible();
  isAway = false;
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled();
  await expect(page.getByText('cannot be read')).toHaveCount(0);
});
