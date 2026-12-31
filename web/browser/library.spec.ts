import { expect, type Locator, type Page } from '@playwright/test';

import { test } from './app';
import { goTo } from './libraryPage';
import { answerMake } from './makeServer';
import {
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
  noChance,
  open,
  press,
  record,
  RIGHT,
  stateOf,
} from './music';
import { RUNNING } from './sessions';

test.use({ music: 'sample' });

const row = (page: Page, name: string) =>
  page.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) });
const current = (page: Page) => page.locator('tr[aria-current]').getByRole('rowheader');
const texts = (cells: Locator) => cells.allInnerTexts();

test('every track is there with what is known of it, the newest first', async ({ page }) => {
  await page.goto('/library');
  const rows = page.getByRole('table', { name: 'Tracks' }).locator('tbody tr');
  await expect(rows).toHaveCount(6);
  expect(await texts(rows.locator('td:nth-child(3)'))).toEqual([
    'Cinematic',
    'Cinematic',
    'Electronic',
    'Classical',
    'Electronic',
    'Electronic',
  ]);
  const cells = await texts(row(page, 'Rain on the roof').locator('td'));
  expect(cells.slice(1, 5)).toEqual(['Classical', 'Calm', '90 bpm', '0:14']);
  expect(cells[5]).toMatch(/^1 Mar/); // and in another year than that of the sample, the year
  // No beat was found in the newest one.
  expect((await texts(rows.first().locator('td')))[3]).toBe('');
});

test('under a name stands the preset that the track came from, in a row as high as the others', async ({
  page,
}) => {
  await give(page, [{ ...LEFT, name: 'Northern Cove', preset: 'Lantern hours' }, RIGHT]);
  await page.goto('/library');
  const cove = row(page, 'Northern Cove from Lantern hours');
  await expect(cove).toBeVisible();
  await expect(row(page, 'right')).toBeVisible();
  expect((await cove.boundingBox())?.height).toBe((await row(page, 'right').boundingBox())?.height);
  // Its buttons have the name of the track alone.
  await expect(page.getByRole('button', { name: 'Play Northern Cove', exact: true })).toBeVisible();
});

test('a row plays its track, then the selection goes on, and Previous goes back to it', async ({
  page,
}) => {
  const other = { ...BOTH, category: 'Classical' };
  await open(page, [LEFT, RIGHT, other], { category: 'Electronic' });
  await press(page, 'Play');
  await hears(page, 0.5, 0);

  await goTo(page, 'Library');
  await press(page, 'Play both');
  await hears(page, 0.3, 0.3);
  await expect(current(page)).toHaveText('both');
  await expect(bar(page)).toContainText('both');

  await press(page, 'Next');
  await hears(page, 0, 0.5);
  await expect(current(page)).toHaveText('right');
  await press(page, 'Previous');
  await hears(page, 0.3, 0.3);
  await expect(current(page)).toHaveText('both');
  await press(page, 'Previous');
  await hears(page, 0.5, 0);
  await goTo(page, 'Listen');
  await expect(control(page)).toHaveText('Electronic 2 tracks');

  const blocks = await blocksOf(page);
  expect(longestSilence(blocks)).toBeLessThan(0.01);
  expect(largestStep(blocks)).toBeLessThan(CLICK);
});

test('a row plays its track to the end, also past the end of the one before it', async ({
  page,
}) => {
  const [left, both] = [
    { ...LEFT, length: 9 },
    { ...BOTH, length: 12, category: 'Classical' },
  ];
  await open(page, [left, RIGHT, both], { category: 'Electronic' });
  await goTo(page, 'Library');
  await press(page, 'Play left');
  await comesTo(page, 3);
  await press(page, 'Play both');
  await comesTo(page, 15);
  const blocks = await blocksOf(page);
  const fromBoth = blocks.find(({ right }) => right > 0)?.time ?? NaN;
  const alone = blocks.findLast(({ right }) => Math.abs(right - 0.3) < 0.001)?.time ?? NaN;
  expect(alone - fromBoth).toBeCloseTo(8, 0); // the fade into the next one starts 4 s before the end
  await hears(page, 0, 0.5);
  expect(largestStep(blocks)).toBeLessThan(CLICK);
});

test('the row of the current track pauses it and goes on, and is marked all the time', async ({
  page,
}) => {
  await noChance(page);
  await record(page);
  await give(page, [LEFT, { ...RIGHT, length: 8 }]);
  await page.goto('/library');
  await expect(current(page)).toHaveText('left');
  await press(page, 'Play right');
  await hears(page, 0, 0.5);

  await press(page, 'Pause right');
  await expect.poll(stateOf(page)).toBe('suspended');
  await expect(current(page)).toHaveText('right');
  await expect(row(page, 'right')).toHaveCSS('background-color', 'rgb(28, 24, 22)');
  await press(page, 'Play right');
  await expect(page.getByRole('button', { name: 'Pause right' })).toBeVisible();
  await expect(current(page)).toHaveText('left', { timeout: 15_000 });
  await hears(page, 0.5, 0);
  const blocks = await blocksOf(page);
  const from = blocks.find(({ right }) => right > 0)?.time ?? NaN;
  const to = blocks.find(({ left }) => left > 0)?.time ?? NaN;
  expect(to - from).toBeCloseTo(4, 0); // it did not begin again
});

test('while paused another row plays its own track, and nothing more of the one before', async ({
  page,
}) => {
  await open(page, [LEFT, RIGHT]);
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await press(page, 'Pause');
  await expect.poll(stateOf(page)).toBe('suspended');
  const heard = (await blocksOf(page)).length;

  await goTo(page, 'Library');
  await press(page, 'Play right');
  await hears(page, 0, 0.5);
  const after = (await blocksOf(page)).slice(heard + 8); // the recorder sends 8 at a time
  expect(Math.max(...after.map(({ left }) => left))).toBeLessThan(0.01);
});

test('a row plays also when nothing matches the selection', async ({ page }) => {
  await noChance(page);
  await record(page);
  await give(page, [{ ...LEFT, length: 5 }, RIGHT], { mood: 'Steady' });
  await page.goto('/library');
  await expect(bar(page)).toContainText('Nothing in Steady');
  await press(page, 'Play left');
  await hears(page, 0.5, 0);
  await expect(bar(page)).toContainText('left');
  await expect(bar(page)).toContainText('Nothing in Steady', { timeout: 15_000 }); // it is over
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeDisabled();
});

test('a track whose file is gone gives way to the one that was next', async ({ page }) => {
  await open(page, [LEFT, RIGHT, BOTH]);
  await page.route('/api/tracks/both/audio', (route) => route.fulfill({ status: 404 }));
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await goTo(page, 'Library');
  await press(page, 'Play both');
  await hears(page, 0, 0.5);
  await expect(current(page)).toHaveText('right');
});

test('a like in a row shows in the bar, and one in the bar in the row', async ({ page }) => {
  await give(page, [LEFT]);
  await page.goto('/library');
  const inRow = page.getByRole('button', { name: 'Like left' });
  const inBar = page.getByRole('button', { name: 'Like', exact: true });
  await inRow.click();
  await expect(inRow).toHaveAttribute('aria-pressed', 'true');
  await expect(inBar).toHaveAttribute('aria-pressed', 'true');
  await inBar.click();
  await expect(inRow).toHaveAttribute('aria-pressed', 'false');
});

test('a track that landed plays from its row on Make, until it leaves the library', async ({
  page,
}) => {
  await noChance(page);
  await record(page);
  await give(page, [LEFT, { ...RIGHT, name: 'Harbor Lamp' }]);
  await answerMake(page, { news: RUNNING });
  await page.goto('/make');
  await press(page, 'Play Harbor Lamp');
  await hears(page, 0, 0.5);
  await expect(bar(page)).toContainText('Harbor Lamp');
  await expect(page.getByRole('button', { name: 'Pause Harbor Lamp' })).toBeVisible();
  await press(page, 'Not for me');
  await press(page, 'Remove?');
  await hears(page, 0.5, 0);
  await expect(page.getByRole('list', { name: 'Tracks' }).getByRole('button')).toHaveCount(0);
});
