import { expect, type Locator, type Page } from '@playwright/test';

import type { Selection } from '../src/player/selection';
import { test } from './app';
import { useTestFonts } from './fonts';
import { openFrame } from './frames';
import { settle } from './motion';
import {
  bar,
  blocksOf,
  BOTH,
  CLICK,
  control,
  give,
  hears,
  largestStep,
  LEFT,
  noChance,
  open,
  press,
  record,
  RIGHT,
  stateOf,
  type Tone,
  track,
} from './music';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** The library of frame 04, as far as it is seen there. */
const CLASSICAL: Tone[] = [
  ...Array.from({ length: 4 }, (_, i) => ({ ...LEFT, name: `s${String(i)}`, mood: 'Steady' })),
  ...Array.from({ length: 5 }, (_, i) => ({ ...LEFT, name: `c${String(i)}`, mood: 'Calm' })),
].map((tone) => ({ ...tone, category: 'Classical' }));
const NOTHING = { category: 'Classical', mood: 'Driving' };

/** How a text and what it stands in look. */
const looks = (part: Locator) =>
  part.evaluate((element) => {
    const { font, color, letterSpacing } = getComputedStyle(element);
    return { font: font.replace(/ \/ .*?px/, ''), color, letterSpacing };
  });
const boxLooks = (part: Locator) =>
  part.evaluate((element) => {
    const { height, padding, gap, borderRadius, borderTopColor, borderTopWidth, backgroundColor } =
      getComputedStyle(element);
    const edge = borderTopWidth === '0px' ? 'none' : borderTopColor;
    return { height, padding, gap, borderRadius, edge, backgroundColor };
  });

test('nothing matches looks as in frame 04, with the nearest and the wider selection', async ({
  page,
}) => {
  const parts = (page: Page) => ({
    title: page.getByRole('heading', { name: 'Nothing in Classical · Driving' }),
    word: page.getByText('Nearest with tracks'),
    nearest: page.getByRole('button', { name: 'Classical · Steady 4 tracks' }),
    wider: page.getByRole('button', { name: 'Classical 9 tracks' }),
  });
  const read = async (page: Page) => {
    const { title, word, nearest, wider } = parts(page);
    const [a, b, c, d] = await Promise.all(
      [title, word, nearest, wider].map((part) => part.boundingBox()),
    );
    return {
      title: await looks(title),
      word: await looks(word),
      nearest: [await boxLooks(nearest), await looks(nearest.locator('span').first())],
      nearestCount: await looks(nearest.locator('span').last()),
      wider: [await boxLooks(wider), await looks(wider.locator('span').first())],
      widerCount: await looks(wider.locator('span').last()),
      below: [b, c, d].map((box) => (box?.y ?? NaN) - (a?.y ?? NaN)),
      same: a?.x === c?.x && c?.x === d?.x && c?.width === d?.width,
    };
  };
  await openFrame(page, '04-mac-nothing-matches.html');
  const drawn = await read(page);

  await give(page, CLASSICAL, NOTHING);
  await page.goto('/listen');
  await useTestFonts(page);
  await settle(page);
  expect(await read(page)).toEqual(drawn);
  await expect(control(page)).toHaveText('Classical · Driving 0 tracks');
  await expect(page.getByText('paused')).toBeVisible();
  for (const name of ['Previous', 'Play', 'Next']) await expect(button(page, name)).toBeDisabled();
  for (const name of ['Like', 'Not for me', 'Off']) await expect(button(page, name)).toHaveCount(0);
});

test('without a track the background is its rings alone, and not greyed', async ({ page }) => {
  await give(page, CLASSICAL, NOTHING);
  await page.goto('/listen');
  await expect(page.getByRole('heading')).toBeVisible();
  const [background, scrim] = await page.getByRole('main').evaluate((main) => {
    const drawn = main.querySelector('[aria-hidden="true"]');
    const fields = [...main.querySelectorAll('*')].filter((part) =>
      getComputedStyle(part).backgroundImage.includes('gradient'),
    );
    return [drawn && getComputedStyle(drawn).filter, fields.length];
  });
  expect([background, scrim]).toEqual(['none', 0]);
});

/** Listen with these tracks, of which none is in the selection. */
async function openNothing(page: Page, tones: Tone[], selection: Partial<Selection>) {
  await noChance(page);
  await record(page);
  await give(page, tones, selection);
  await page.goto('/listen');
  await expect(track(page)).toContainText('Nothing in');
}

for (const [name, left, right] of [
  ['Classical · Steady', 0, 0.5],
  ['Classical', 0.5, 0],
] as const) {
  test(`with nothing to play, one click on ${name} chooses it and plays it`, async ({ page }) => {
    const calm = { ...LEFT, category: 'Classical' };
    await openNothing(page, [calm, { ...calm, ...RIGHT, mood: 'Steady' }], NOTHING);
    const request = page.waitForRequest('/api/player/selection');
    await page.getByRole('button', { name: new RegExp(`^${name} \\d`) }).click();
    await expect(control(page)).toContainText(name);
    const mood = name === 'Classical' ? null : 'Steady';
    expect((await request).postDataJSON()).toEqual({ ...NOTHING, favourites: false, mood });
    await hears(page, left, right);
  });
}

test('the last track of the selection is removed: it fades out, and Tab goes on to the nearest', async ({
  page,
}) => {
  await open(page, [LEFT, { ...RIGHT, mood: 'Steady' }], { mood: 'Calm' });
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await page.getByRole('button', { name: 'Like' }).focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(button(page, 'Remove?')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(track(page)).toHaveText('Nothing in Calm');
  await expect.poll(stateOf(page)).toBe('suspended');
  expect(largestStep(await blocksOf(page))).toBeLessThan(CLICK);

  // There is a history, but nothing to go on from.
  for (const key of ['ArrowLeft', 'ArrowRight', 'Space', 'l']) await page.keyboard.press(key);
  await expect(track(page)).toHaveText('Nothing in Calm');

  await page.keyboard.press('Tab');
  const nearest = page.getByRole('button', { name: 'Steady 1 track' });
  await expect(nearest).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(track(page)).toHaveText('right');
  await hears(page, 0, 0.5);
  await page.keyboard.press('Space');
  await expect(button(page, 'Play')).toBeVisible();
});

const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });

test('the focus goes to what stands in the place of the last track, and then to the track of an offer', async ({
  page,
}) => {
  const steady = [RIGHT, BOTH].map((tone) => ({ ...tone, mood: 'Steady' }));
  await open(page, [LEFT, ...steady], { mood: 'Calm' });
  await button(page, 'Not for me').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(heading(page, 'Nothing in Calm')).toBeFocused();
  await expect(heading(page, 'Nothing in Calm')).toHaveCSS('outline-style', 'solid');

  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(heading(page, 'right')).toBeFocused();

  // Each track has a heading of its own.
  await page.keyboard.press('ArrowRight');
  await expect(heading(page, 'both')).toBeFocused();
});

test('by mouse the focus goes there too, and is not shown', async ({ page }) => {
  await open(page, [LEFT]);
  await press(page, 'Not for me');
  await press(page, 'Remove?');
  await expect(heading(page, 'No tracks yet')).toBeFocused();
  await expect(heading(page, 'No tracks yet')).toHaveCSS('outline-style', 'none');
});

test('the last Favourite that is no longer liked plays to its end, and then nothing matches', async ({
  page,
}) => {
  await open(page, [{ ...LEFT, length: 3, liked: true }, RIGHT], { favourites: true });
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await press(page, 'Like');
  await expect(control(page)).toHaveText('Favourites 0 tracks');
  await expect(track(page)).toHaveText('left');
  await expect(button(page, 'Pause')).toBeVisible();

  await expect(track(page)).toHaveText('Nothing in Favourites');
  await expect(page.getByText('paused')).toBeVisible();
  await expect.poll(stateOf(page)).toBe('suspended');
  // The nearest and the wider one are the same here.
  const offers = page.getByRole('main').getByRole('button', { name: / tracks?$/ });
  await expect(offers).toHaveText(['Favourites 0 tracks', 'Everything 2 tracks']);
  const blocks = await blocksOf(page);
  const from = blocks.find(({ left }) => left > 0)?.time ?? NaN;
  const to = blocks.findLast(({ left }) => left > 0.001)?.time ?? NaN;
  expect(to - from).toBeCloseTo(3, 1);
});

test('Next from the last Favourite that is no longer liked ends it', async ({ page }) => {
  await open(page, [{ ...LEFT, liked: true }, RIGHT], { favourites: true });
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await press(page, 'Like');
  await press(page, 'Next');
  await expect(track(page)).toHaveText('Nothing in Favourites');
  await expect.poll(stateOf(page)).toBe('suspended');
  expect(largestStep(await blocksOf(page))).toBeLessThan(CLICK);
});

test('the empty library looks as in frame 05, and leads to Make', async ({ page }) => {
  await openFrame(page, '05-mac-empty-library.html');
  const title = page.getByRole('heading', { name: 'No tracks yet' });
  const line = page.getByText('Tracks are made in');
  const read = async () => {
    const [a, b] = [await title.boundingBox(), await line.boundingBox()];
    return [await looks(title), await looks(line), (b?.y ?? NaN) - (a?.y ?? NaN)];
  };
  const drawn = await read();

  await page.goto('/listen'); // the library is empty
  await useTestFonts(page);
  await expect(title).toBeVisible();
  await settle(page);
  expect(await read()).toEqual(drawn);
  await expect(control(page)).toHaveText('Everything 0 tracks');
  await expect(control(page)).toBeDisabled();
  for (const name of ['Previous', 'Play', 'Next']) await expect(button(page, name)).toBeDisabled();
  await expect(page.getByRole('timer')).toHaveText('0:00:00');
  await expect(page.getByText('this sitting')).toBeVisible();

  await page.getByRole('main').getByRole('link', { name: 'Make' }).click();
  await expect(page.getByRole('main', { name: 'Make' })).toBeAttached();
  await expect(bar(page)).toContainText('No tracks yet');
  for (const name of ['Previous', 'Play', 'Next', 'Like', 'Not for me']) {
    await expect(button(page, name)).toBeDisabled();
  }
});

test('the bar says that nothing matches, and stays as high as it is', async ({ page }) => {
  await give(page, CLASSICAL, NOTHING);
  await page.goto('/library');
  await expect(bar(page)).toContainText('Nothing in Classical · Driving');
  for (const name of ['Previous', 'Play', 'Next', 'Like', 'Not for me']) {
    await expect(button(page, name)).toBeDisabled();
  }
  await expect(button(page, 'High')).toBeDisabled(); // there is no mood to set it for
  await expect(page.getByRole('slider', { name: 'Volume' })).toBeEnabled();
  expect((await bar(page).boundingBox())?.height).toBe(72);
});

test('a saved selection of a category that is gone falls back to what there is', async ({
  page,
}) => {
  await open(page, [LEFT, { ...BOTH, mood: 'Steady' }], { category: 'Polka', mood: 'Calm' });
  await expect(control(page)).toHaveText('Calm 1 track');
});
