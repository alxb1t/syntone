import { expect, type Page } from '@playwright/test';

import { test } from './app';
import { useTestFonts } from './fonts';
import { coloursAt, differences, openFrame } from './frames';
import { settle } from './motion';
import {
  blocksOf,
  BOTH,
  CLICK,
  comesTo,
  give,
  hears,
  largestStep,
  LEFT,
  levelOf,
  longestSilence,
  open,
  press,
  RIGHT,
  stateOf,
  type Tone,
  track,
} from './music';

const control = (page: Page) => page.locator('button[aria-expanded]');
const picker = (page: Page) => page.getByRole('dialog', { name: 'Selection' });
const cell = (page: Page, name: string) => picker(page).getByRole('button', { name, exact: true });
const saved = (page: Page) => page.waitForRequest('/api/player/selection');

async function choose(page: Page, name: string) {
  await control(page).click();
  await cell(page, name).click();
}

const STEADY: Tone = { ...RIGHT, mood: 'Steady' };
const CINEMATIC: Tone = { ...BOTH, category: 'Cinematic' };

test('two clicks change the selection: it fades to another track in a second, and is saved', async ({
  page,
}) => {
  await open(page, [LEFT, STEADY, CINEMATIC]);
  await expect(control(page)).toHaveText('Everything 3 tracks');
  await press(page, 'Play');
  await hears(page, 0.5, 0);

  const request = saved(page);
  await choose(page, 'Any, Steady, 1 track');
  await expect(picker(page)).toHaveCount(0);
  await expect(control(page)).toHaveText('Steady 1 track');
  await expect(control(page)).toBeFocused();
  await expect(track(page)).toHaveText('right');
  expect((await request).postDataJSON()).toEqual({
    favourites: false,
    category: null,
    mood: 'Steady',
  });
  await hears(page, 0, 0.5);
  const blocks = await blocksOf(page);
  const from = blocks.find(({ right }) => right > 0)?.time ?? NaN;
  const to = blocks.findLast(({ left }) => left > 0.001)?.time ?? NaN;
  expect(to - from).toBeGreaterThan(0.95);
  expect(to - from).toBeLessThan(1.05);
  expect(largestStep(blocks)).toBeLessThan(CLICK);

  // The history is the one of the sitting, not of the selection.
  await press(page, 'Previous');
  await expect(track(page)).toHaveText('left');
});

test('a track that is in the new selection too fades to another one all the same', async ({
  page,
}) => {
  await open(page, [LEFT, RIGHT, CINEMATIC]);
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await choose(page, 'Electronic, any mood, 2 tracks');
  await expect(track(page)).toHaveText('right');
  await hears(page, 0, 0.5);
});

test('the only track of the new selection plays on when it is the one that plays', async ({
  page,
}) => {
  await open(page, [LEFT, STEADY, CINEMATIC]);
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await choose(page, 'Electronic, Calm, 1 track');
  await expect(control(page)).toHaveText('Electronic · Calm 1 track');
  const from = (await blocksOf(page)).length;
  await expect.poll(async () => (await blocksOf(page)).length).toBeGreaterThan(from + 400);
  const after = (await blocksOf(page)).slice(from);
  expect(Math.min(...after.map(({ left }) => left))).toBeCloseTo(0.5, 3);
  await expect(page.getByRole('button', { name: 'Previous' })).toBeDisabled();
});

test('the current selection chosen again only closes the picker', async ({ page }) => {
  await open(page, [LEFT, RIGHT]);
  let saves = 0;
  page.on('request', (request) => {
    if (request.url().endsWith('/selection')) saves++;
  });
  await choose(page, 'Any, any mood, 2 tracks');
  await expect(picker(page)).toHaveCount(0);
  await expect(track(page)).toHaveText('left');
  await expect(page.getByRole('button', { name: 'Previous' })).toBeDisabled();
  await choose(page, 'Any, Calm, 2 tracks');
  await expect(track(page)).toHaveText('right');
  expect(saves).toBe(1);
});

test('a selection chosen while paused stays paused, and Play starts its track', async ({
  page,
}) => {
  await open(page, [LEFT, CINEMATIC]);
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await press(page, 'Pause');
  await expect.poll(stateOf(page)).toBe('suspended');
  const heard = (await blocksOf(page)).length;
  await choose(page, 'Cinematic, any mood, 1 track');
  await expect(track(page)).toHaveText('both');
  await press(page, 'Play');
  await hears(page, 0.3, 0.3);
  const after = (await blocksOf(page)).slice(heard + 8); // the recorder sends 8 at a time
  expect(Math.max(...after.map(({ left }) => left))).toBeLessThan(0.31);
});

test('a next track that already waits gives way when it is not in the new selection', async ({
  page,
}) => {
  // The first one ends with a fade of 3 s into the second, unless something else is chosen before.
  await open(page, [{ ...LEFT, length: 6 }, STEADY, { ...BOTH, level: [0.3, 0] }]);
  const there = page.waitForResponse('/api/tracks/right/audio');
  await press(page, 'Play');
  await there;
  await comesTo(page, 1);
  await choose(page, 'Electronic, Calm, 2 tracks');
  await expect(track(page)).toHaveText('both');
  await comesTo(page, 5);
  expect(await levelOf(page)()).toEqual([0.3, 0]);
  const blocks = await blocksOf(page);
  expect(Math.max(...blocks.map(({ right }) => right))).toBe(0);
  expect(longestSilence(blocks)).toBeLessThan(0.01);
});

test('of two quick choices the last one is saved last, however slow the first is', async ({
  page,
}) => {
  await open(page, [LEFT, STEADY, CINEMATIC]);
  const moods: unknown[] = [];
  let letGo = () => {}; // eslint-disable-line @typescript-eslint/no-empty-function
  const free = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  await page.route('/api/player/selection', async (route) => {
    if (moods.length === 0) {
      moods.push('sent');
      await free;
    }
    moods.push((route.request().postDataJSON() as { mood: unknown }).mood);
    await route.fulfill({ status: 204 });
  });
  await choose(page, 'Any, Steady, 1 track');
  await choose(page, 'Any, Calm, 2 tracks');
  await expect(control(page)).toHaveText('Calm 2 tracks');
  letGo();
  await expect.poll(() => moods).toEqual(['sent', 'Steady', 'Calm']);
});

test('a selection that cannot be saved plays all the same', async ({ page }) => {
  await open(page, [LEFT, STEADY]);
  await page.route('/api/player/selection', (route) => route.fulfill({ status: 500 }));
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  const answer = page.waitForResponse('/api/player/selection');
  await choose(page, 'Any, Steady, 1 track');
  await answer;
  await hears(page, 0, 0.5);
  await expect(control(page)).toHaveText('Steady 1 track');
});

test('the picker by keyboard alone: arrows, Return, Esc', async ({ page }) => {
  // Classical has no track; Cinematic none that is calm.
  await open(page, [LEFT, STEADY, { ...CINEMATIC, mood: 'Steady', liked: true }]);
  await page.getByRole('link', { name: 'GPU idle' }).focus();
  await page.keyboard.press('Tab');
  await expect(control(page)).toBeFocused();
  await page.keyboard.press('Enter');
  const everything = cell(page, 'Any, any mood, 3 tracks');
  await expect(everything).toBeFocused();
  await expect(everything).toHaveAttribute('aria-pressed', 'true');
  await expect(everything).toHaveCSS('outline', '2px solid rgb(240, 167, 60)');

  await page.keyboard.press('ArrowUp');
  await expect(cell(page, 'Favourites, 1 track')).toBeFocused();
  await page.keyboard.press('ArrowUp'); // the edge
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight'); // nothing is driving
  await expect(cell(page, 'Any, Steady, 2 tracks')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown'); // over Classical
  await expect(cell(page, 'Cinematic, Steady, 1 track')).toBeFocused();
  await page.keyboard.press('ArrowLeft'); // over Calm
  await expect(cell(page, 'Cinematic, any mood, 1 track')).toBeFocused();
  await expect(track(page)).toHaveText('left'); // the arrows were not the player's

  await page.keyboard.press('Escape');
  await expect(picker(page)).toHaveCount(0);
  await expect(control(page)).toBeFocused();
  await expect(control(page)).toHaveText('Everything 3 tracks');

  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(control(page)).toHaveText('Favourites 1 track');
  await expect(control(page)).toBeFocused();
  await expect(control(page)).toHaveCSS('outline-style', 'solid');
  await expect(track(page)).toHaveText('both');
});

test('Tab goes on past the picker, and closes it', async ({ page }) => {
  await open(page, [LEFT, RIGHT]);
  await control(page).press('Enter');
  await expect(cell(page, 'Any, any mood, 2 tracks')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(control(page)).toBeFocused();
  await expect(picker(page)).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(cell(page, 'Any, any mood, 2 tracks')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Off' })).toBeFocused();
  await expect(picker(page)).toHaveCount(0);

  await control(page).press('Enter');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Escape'); // on the control too
  await expect(picker(page)).toHaveCount(0);
  await expect(control(page)).toBeFocused();
});

test('a click beside the picker closes it and presses nothing, one on its control closes it', async ({
  page,
}) => {
  await open(page, [LEFT, RIGHT]);
  await control(page).click();
  await expect(picker(page)).toBeVisible();
  const next = await page.getByRole('button', { name: 'Next' }).boundingBox();
  await page.mouse.click((next?.x ?? 0) + 24, (next?.y ?? 0) + 24);
  await expect(picker(page)).toHaveCount(0);
  await expect(track(page)).toHaveText('left');
  await control(page).click();
  await expect(picker(page)).toBeVisible();
  await control(page).click();
  await expect(picker(page)).toHaveCount(0);
});

test('the other keys of the player go on while it is open, and the counts follow a like', async ({
  page,
}) => {
  await open(page, [LEFT, { ...RIGHT, liked: true }]);
  await control(page).click();
  await expect(cell(page, 'Favourites, 1 track')).toBeVisible();
  await page.keyboard.press('l');
  await expect(cell(page, 'Favourites, 2 tracks')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(picker(page)).toBeVisible();
  await hears(page, 0.5, 0);
});

test('a cell without a track is not chosen, and keeps the focus when its last one goes', async ({
  page,
}) => {
  await open(page, [{ ...LEFT, liked: true }, RIGHT]);
  await control(page).press('Enter');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('l');
  const favourites = cell(page, 'Favourites, 0 tracks');
  await expect(favourites).toBeDisabled();
  await expect(favourites).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(picker(page)).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(cell(page, 'Any, any mood, 2 tracks')).toBeFocused();
  await expect(cell(page, 'Classical, Calm, 0 tracks')).toBeDisabled();
});

/** The library of frame 03. */
const COUNTS = {
  Electronic: [4, 5, 3],
  Classical: [5, 4, 0],
  Cinematic: [4, 4, 6],
};
const FRAME = Object.entries(COUNTS)
  .flatMap(([category, counts]) =>
    counts.flatMap((count, i) =>
      Array.from({ length: count }, (_, n) => ({
        name: `${category} ${String(i)} ${String(n)}`,
        category,
        mood: ['Calm', 'Steady', 'Driving'][i] ?? '',
        level: [0, 0] as Tone['level'],
        length: 60,
      })),
    ),
  )
  .map((tone, i) => ({ ...tone, liked: i < 9 }));

test('the picker is the one of frame 03, to the pixel, over a darker background', async ({
  page,
}) => {
  await openFrame(page, '03-mac-picker.html');
  const drawn = await page.screenshot({ clip: { x: 16, y: 96, width: 368, height: 306 } });

  await give(page, FRAME, { category: 'Cinematic', mood: 'Calm' });
  await page.goto('/listen');
  await useTestFonts(page);
  const box = await control(page).boundingBox();
  const spot = [{ x: 500, y: 900 }];
  const [before = []] = await coloursAt(page, spot);
  await control(page).click();
  await page.mouse.move(0, 0);
  await settle(page);
  const [after = []] = await coloursAt(page, spot);
  const ground = [20, 17, 15].map((value) => value * 0.7); // the background is paused
  for (const [i, value] of before.entries()) {
    // 60 % of the picture was seen, and now 32 %.
    const base = ground[i] ?? NaN;
    expect(Math.abs((after[i] ?? NaN) - (base + ((value - base) * 0.32) / 0.6))).toBeLessThan(2);
  }

  await expect(control(page)).toHaveCSS('background-color', 'rgb(39, 34, 32)');
  await expect(control(page)).toHaveCSS('border-color', 'rgb(115, 105, 96)');
  const place = await picker(page).boundingBox();
  expect(place).toEqual({
    x: (box?.x ?? NaN) - 8,
    y: (box?.y ?? NaN) + 44 + 8,
    width: 368,
    height: 306,
  });
  const built = await picker(page).screenshot();
  // Its corners and a trace of what is behind it are another background.
  const inside = [{ name: 'the picker', x: 8, y: 8, width: 352, height: 290 }];
  expect(await differences(page, drawn, built, inside, 5)).toEqual([]);
});

test('with 8 categories and 5 moods it still fits, at 1024 too', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await give(page, [LEFT]);
  await page.route('/api/player', (route) =>
    route.fulfill({
      json: {
        categories: Array.from({ length: 8 }, (_, i) => ({
          name: `Category ${String(i)}`,
          hue: 0,
        })),
        moods: Array.from({ length: 5 }, (_, i) => `Mood ${String(i)}`),
        tracks: Array.from({ length: 500 }, (_, i) => ({
          id: String(i),
          name: String(i),
          category: `Category ${String(i % 8)}`,
          mood: `Mood ${String(i % 5)}`,
          length: 300,
          loudness: null,
          liked: false,
        })),
        selection: { favourites: false, category: 'Category 7', mood: 'Mood 4' },
        pulse: 'Off',
      },
    }),
  );
  await page.goto('/listen');
  await useTestFonts(page);
  await control(page).press('Enter');
  const last = cell(page, 'Category 7, Mood 4, 12 tracks');
  await expect(last).toBeFocused();
  await expect(last).toHaveCSS('height', '40px');
  await expect(last).toBeInViewport({ ratio: 1 });
  await expect(picker(page)).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1024);
});
