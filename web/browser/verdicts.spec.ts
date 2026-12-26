import { expect, type Page } from '@playwright/test';

import { test } from './app';
import {
  blocksOf,
  BOTH,
  CLICK,
  comesTo,
  hears,
  largestStep,
  LEFT,
  longestSilence,
  open,
  press,
  RIGHT,
  stateOf,
  track,
} from './music';

test.use({ music: 'a sample to change' });

const like = (page: Page) => page.getByRole('button', { name: 'Like' });

/** Both steps. */
async function remove(page: Page) {
  await press(page, 'Not for me');
  await press(page, 'Remove?');
}

test('a like and a not for me are there after a reload', async ({ page }) => {
  // The tests of another file may have left another one there.
  const selection = { favourites: false, category: 'Electronic', mood: null };
  await page.request.put('/api/player/selection', { data: selection });
  await page.goto('/listen');
  await expect(page.getByRole('button', { name: 'Electronic 3 tracks' })).toBeVisible();
  const name = (await track(page).textContent()) ?? '';
  const isLiked = async () => {
    const library = (await (await page.request.get('/api/player')).json()) as {
      tracks: { name: string; liked: boolean }[];
    };
    return library.tracks.find((track) => track.name === name)?.liked;
  };
  const before = await isLiked();
  await expect(like(page)).toHaveAttribute('aria-pressed', String(before));
  await press(page, 'Like');
  await expect(like(page)).toHaveAttribute('aria-pressed', String(!before));
  await expect.poll(isLiked).toBe(!before);

  await remove(page);
  await expect(page.getByRole('button', { name: 'Electronic 2 tracks' })).toBeVisible();
  await expect(track(page)).not.toHaveText(name);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Electronic 2 tracks' })).toBeVisible();
  expect(await isLiked()).toBeUndefined();
});

test('what another program says of a track shows within 5 seconds on a page that nobody touches', async ({
  page,
}) => {
  await page.goto('/library');
  const heart = page.getByRole('button', { name: 'Like Glass Pier' });
  const isLiked = (await heart.getAttribute('aria-pressed')) === 'true';
  for (const liked of [!isLiked, isLiked]) {
    await page.request.put('/api/tracks/20260301-090600-cinematic/liked', { data: liked });
    await expect(heart).toHaveAttribute('aria-pressed', String(liked), { timeout: 5000 });
  }
});

test('not for me fades to the next track in a second, and going back passes it by', async ({
  page,
}) => {
  await open(page, [LEFT, RIGHT, BOTH]);
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await press(page, 'Next');
  await hears(page, 0, 0.5);

  await press(page, 'Not for me');
  await expect(track(page)).toHaveText('right');
  await press(page, 'Remove?');
  await expect(track(page)).toHaveText('both');
  await hears(page, 0.3, 0.3);
  const blocks = await blocksOf(page);
  const { time: to = NaN } = blocks.at(-1) ?? {};
  const from = blocks.findLast(({ right }) => right > 0.499)?.time ?? NaN;
  expect(to - from).toBeLessThan(1.5);
  expect(largestStep(blocks)).toBeLessThan(CLICK);
  expect(longestSilence(blocks)).toBeLessThan(0.01);

  await press(page, 'Previous');
  await expect(track(page)).toHaveText('left');
  await expect(page.getByRole('button', { name: 'Previous' })).toBeDisabled();
});

test('not for me while paused stays paused, and Play starts the next track', async ({ page }) => {
  await open(page, [LEFT, RIGHT]);
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await press(page, 'Pause');
  await expect.poll(stateOf(page)).toBe('suspended');
  const heard = (await blocksOf(page)).length;

  await remove(page);
  await expect(track(page)).toHaveText('right');
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled();
  await press(page, 'Play');
  await hears(page, 0, 0.5);
  const after = (await blocksOf(page)).slice(heard + 8); // the recorder sends 8 at a time
  expect(Math.max(...after.map(({ left }) => left))).toBeLessThan(0.01);
});

test('after the last track the sound fades out, and there is nothing to play', async ({ page }) => {
  await open(page, [LEFT]);
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await remove(page);

  await expect(page.getByRole('button', { name: 'Everything 0 tracks' })).toBeVisible();
  await expect(track(page)).toHaveText('No tracks yet');
  for (const name of ['Previous', 'Play', 'Next']) {
    await expect(page.getByRole('button', { name, exact: true })).toBeDisabled();
  }
  await expect.poll(stateOf(page)).toBe('suspended');
  const blocks = await blocksOf(page);
  expect(blocks.at(-1)?.left).toBeLessThan(0.005);
  const timeAt = (level: number) => blocks.findLast(({ left }) => left > level)?.time ?? NaN;
  expect(timeAt(0.005) - timeAt(0.49)).toBeGreaterThan(0.5); // no cut
  expect(largestStep(blocks)).toBeLessThan(CLICK);
});

test('a not for me that cannot be saved changes nothing', async ({ page }) => {
  await open(page, [LEFT, RIGHT]);
  await page.route('/api/tracks/*/not-for-me', (route) => route.fulfill({ status: 500 }));
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  const answer = page.waitForResponse('/api/tracks/*/not-for-me');
  await remove(page);
  await answer;
  await expect(page.getByRole('button', { name: 'Not for me' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Everything 2 tracks' })).toBeVisible();
  await expect(track(page)).toHaveText('left');
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
});

test('a like while paused leaves the track where it was', async ({ page }) => {
  await open(page, [{ ...LEFT, length: 6 }, RIGHT]);
  await press(page, 'Play');
  await comesTo(page, 0.5);
  await press(page, 'Pause');
  await expect.poll(stateOf(page)).toBe('suspended');
  await press(page, 'Like');
  await press(page, 'Play');

  await expect(track(page)).toHaveText('right');
  await expect.poll(async () => (await blocksOf(page)).at(-1)?.right).toBeGreaterThan(0.01);
  const blocks = await blocksOf(page);
  const from = blocks.find(({ left }) => left > 0)?.time ?? NaN;
  const to = blocks.find(({ right }) => right > 0)?.time ?? NaN;
  expect(to - from).toBeCloseTo(3, 1); // its end fades for the other 3 s
});

test('a track that is no longer liked plays on to its end in Favourites, and not again', async ({
  page,
}) => {
  const liked = [LEFT, RIGHT].map((tone) => ({ ...tone, length: 6, liked: true }));
  await open(page, [...liked, BOTH], { favourites: true });
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await press(page, 'Like');
  await expect(page.getByRole('button', { name: 'Favourites 1 track' })).toBeVisible();
  await expect(track(page)).toHaveText('left');

  await expect(track(page)).toHaveText('right');
  await press(page, 'Next');
  expect(await track(page).textContent()).toBe('right'); // at once: the next one ends it soon
  const blocks = await blocksOf(page);
  const from = blocks.findIndex(({ left }) => left > 0.499);
  const fading = blocks.findIndex(({ right }) => right > 0.001);
  // It was at its full level until the next one came in: the press cut nothing short.
  const between = blocks.slice(from, fading).map(({ left }) => left);
  expect(between.length).toBeGreaterThan(300);
  expect(Math.min(...between)).toBeGreaterThan(0.49);
});
