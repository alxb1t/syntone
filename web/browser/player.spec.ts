import { expect, type Page } from '@playwright/test';

import { test } from './app';
import {
  audioOf,
  blocksOf,
  comesTo,
  give,
  hears,
  largestStep,
  levelOf,
  longestSilence,
  noChance,
  playOffline,
  record,
  rendered,
  stateOf,
  type Tone,
} from './music';

/** The steepest fade there is, at the levels below, is well under this. A cut is far above it. */
const CLICK = 0.01;

const LEFT: Tone = { name: 'left', level: [0.5, 0], length: 60 };
const RIGHT: Tone = { name: 'right', level: [0, 0.5], length: 60 };
const BOTH: Tone = { name: 'both', level: [0.3, 0.3], length: 60 };

const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const track = (page: Page) => page.getByRole('heading', { level: 1 });

/** Listen, with these tracks in this order. */
async function open(page: Page, tones: Tone[]) {
  await noChance(page);
  await record(page);
  await give(page, tones);
  await page.goto('/listen');
  await expect(track(page)).toHaveText(tones[0]?.name ?? '');
}

/** Holds the audio of a track back, once it was asked for, until it is let go. */
async function hold(page: Page, tone: Tone) {
  let letGo = () => {}; // eslint-disable-line @typescript-eslint/no-empty-function
  const free = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  await page.route(audioOf(tone), async (route) => {
    await free;
    await route.fallback().catch(() => undefined); // the app may have called it off
  });
  return { asked: page.waitForRequest(audioOf(tone)), letGo };
}

test('a track ends with a fade of 4 s into the next, each at the same loudness', async ({
  page,
}) => {
  const sampleRate = 8000;
  await noChance(page);
  await playOffline(page, { sampleRate, seconds: 16 });
  await give(page, [
    { ...LEFT, length: 10, loudness: -10 },
    { ...RIGHT, length: 10, loudness: -40 },
  ]);
  await page.goto('/listen');
  await press(page, 'Play');
  const { starts, left, right } = await rendered(page, { starts: 2 });

  const [first = NaN, second = NaN] = starts;
  expect(second - first).toBeCloseTo(6, 9);
  const at = (time: number) =>
    [left, right].map((samples) => samples[Math.round((first + time) * sampleRate)] ?? NaN);
  const down = 0.5 * 10 ** (-6 / 20);
  const up = 0.5 * 10 ** (12 / 20); // no more than that, though -16 LUFS is further
  const expected = [
    [1, 1, 0],
    [5.99, 1, 0],
    [7, Math.cos(Math.PI / 8), Math.sin(Math.PI / 8)],
    [8, Math.SQRT1_2, Math.SQRT1_2],
    [9.99, 0, 1],
    [11.9, 0, 1],
  ];
  for (const [time = NaN, one = NaN, two = NaN] of expected) {
    const [l, r] = at(time);
    expect(l, `left at ${String(time)}`).toBeCloseTo(one * down, 2);
    expect(r, `right at ${String(time)}`).toBeCloseTo(two * up, 2);
  }
});

test('one track after another, without a gap or a click, and without a timer of the page', async ({
  page,
}) => {
  // What a tab in the background comes to, and worse: no timer ever ends.
  await page.addInitScript(() => {
    Object.assign(window, { setTimeout: () => 0, setInterval: () => 0 });
  });
  await open(page, [
    { ...LEFT, length: 2.4 },
    { ...RIGHT, length: 2 },
    { ...BOTH, length: 0.3 },
  ]);
  await press(page, 'Play');

  await expect(track(page)).toHaveText('right');
  await comesTo(page, 5);
  const blocks = await blocksOf(page);
  expect(longestSilence(blocks)).toBeLessThan(0.01);
  expect(largestStep(blocks)).toBeLessThan(CLICK);
  // The order in which they were the loud one. The very short one never is.
  const loud = blocks.flatMap(({ left, right }) => {
    if (left > 0.4 && right < 0.2) return ['left'];
    return right > 0.4 && left < 0.2 ? ['right'] : [];
  });
  expect(loud.filter((name, i) => name !== loud[i - 1]).slice(0, 4)).toEqual([
    'left',
    'right',
    'left',
    'right',
  ]);
});

test('a track alone repeats itself, one over the other', async ({ page }) => {
  await open(page, [{ ...LEFT, length: 1.5 }]);
  await press(page, 'Play');

  await comesTo(page, 4);
  const blocks = await blocksOf(page);
  expect(longestSilence(blocks)).toBeLessThan(0.01);
  expect(largestStep(blocks)).toBeLessThan(CLICK);
  // Two of equal power together are louder than one: 0.5 × √2.
  expect(Math.max(...blocks.map(({ left }) => left))).toBeCloseTo(0.707, 2);
});

test('Next and Previous fade to the other track in a second', async ({ page }) => {
  await open(page, [LEFT, RIGHT, BOTH]);
  await expect(page.getByRole('button', { name: 'Previous' })).toBeDisabled();
  await press(page, 'Play');
  await hears(page, 0.5, 0);

  await press(page, 'Next');
  await expect(track(page)).toHaveText('right');
  await hears(page, 0, 0.5);
  const blocks = await blocksOf(page);
  const from = blocks.find(({ right }) => right > 0)?.time ?? NaN;
  const to = blocks.findLast(({ left }) => left > 0.001)?.time ?? NaN;
  expect(to - from).toBeGreaterThan(0.95);
  expect(to - from).toBeLessThan(1.05);

  await press(page, 'Next');
  await hears(page, 0.3, 0.3);
  await press(page, 'Previous');
  await expect(track(page)).toHaveText('right');
  await hears(page, 0, 0.5);
  await press(page, 'Previous');
  await expect(track(page)).toHaveText('left');
  await expect(page.getByRole('button', { name: 'Previous' })).toBeDisabled();
  await hears(page, 0.5, 0);

  const all = await blocksOf(page);
  expect(largestStep(all)).toBeLessThan(CLICK);
  expect(longestSilence(all)).toBeLessThan(0.01);
});

test('a second press during a fade acts at once', async ({ page }) => {
  // The third one is not heard, so what is left of the other two is.
  await open(page, [{ ...LEFT, length: 6 }, RIGHT, { ...BOTH, level: [0, 0] }]);
  await press(page, 'Play');
  // The first one ends with a fade of 3 s. The press comes early in it.
  await expect(track(page)).toHaveText('right');
  await expect.poll(async () => (await levelOf(page)())[1]).toBeGreaterThan(0.05);
  await press(page, 'Next');
  await expect(track(page)).toHaveText('both');
  await hears(page, 0, 0);

  const blocks = await blocksOf(page);
  const top = blocks.reduce((a, b) => (b.right > a.right ? b : a));
  const end = blocks.findLast(({ left, right }) => Math.max(left, right) > 0.001);
  expect(top.left).toBeGreaterThan(0.1); // both were there
  expect((end?.time ?? NaN) - top.time).toBeLessThan(1.05);
  expect(largestStep(blocks)).toBeLessThan(CLICK);
});

test('Next twice quickly ends on the second track', async ({ page }) => {
  await open(page, [LEFT, RIGHT, BOTH]);
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await page.getByRole('button', { name: 'Next' }).dblclick();

  await expect(track(page)).toHaveText('both');
  await hears(page, 0.3, 0.3);
  expect(largestStep(await blocksOf(page))).toBeLessThan(CLICK);
});

test('a track that comes late does not start once another was asked for', async ({ page }) => {
  await open(page, [LEFT, RIGHT, { ...BOTH, level: [0.3, 0] }]);
  const right = await hold(page, RIGHT);
  await press(page, 'Play');
  await right.asked;
  await hears(page, 0.5, 0);

  await press(page, 'Next');
  await expect(track(page)).toHaveText('right');
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  expect(await levelOf(page)()).toEqual([0.5, 0]); // the one before plays on until then

  await press(page, 'Next');
  await hears(page, 0.3, 0);
  right.letGo();
  await press(page, 'Next'); // again the first one, and time for the late one to do harm
  await hears(page, 0.5, 0);
  expect(Math.max(...(await blocksOf(page)).map(({ right }) => right))).toBe(0);
});

test('back before the next track has come, the first plays on as if nothing was', async ({
  page,
}) => {
  await open(page, [LEFT, RIGHT]);
  const right = await hold(page, RIGHT);
  await press(page, 'Play');
  await right.asked;
  await hears(page, 0.5, 0);

  await press(page, 'Next');
  await press(page, 'Previous');
  right.letGo();
  await expect(track(page)).toHaveText('left');
  const from = (await blocksOf(page)).length;
  await expect.poll(async () => (await blocksOf(page)).length).toBeGreaterThan(from + 400);
  const after = (await blocksOf(page)).slice(from - 1);
  expect(Math.min(...after.map(({ left }) => left))).toBeCloseTo(0.5, 3);
  expect(Math.max(...after.map(({ right }) => right))).toBe(0);
});

test('a next track that comes only after the end starts then', async ({ page }) => {
  await open(page, [{ ...LEFT, length: 1 }, RIGHT]);
  const right = await hold(page, RIGHT);
  await press(page, 'Play');
  await right.asked;
  await expect(track(page)).toHaveText('right');
  await hears(page, 0, 0);
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();

  right.letGo();
  await hears(page, 0, 0.5);
  expect(largestStep(await blocksOf(page))).toBeLessThan(CLICK);
});

test('Pause during a fade holds it, and Play goes on with it', async ({ page }) => {
  await open(page, [{ ...LEFT, length: 6 }, RIGHT]);
  await press(page, 'Play');
  await expect.poll(async () => (await levelOf(page)())[1]).toBeGreaterThan(0.02); // of 3 s
  await press(page, 'Pause');
  await expect.poll(stateOf(page)).toBe('suspended');
  const { time = NaN } = (await blocksOf(page)).at(-1) ?? {};

  await press(page, 'Play');
  await hears(page, 0, 0.5);
  const blocks = await blocksOf(page);
  expect(largestStep(blocks)).toBeLessThan(CLICK);
  expect(blocks.find((block) => block.time > time + 0.1)?.left).toBeGreaterThan(0.02);
});

test('Pause and Play while a track is on its way start it once, and Pause keeps it quiet', async ({
  page,
}) => {
  await open(page, [LEFT]);
  const left = await hold(page, LEFT);
  await press(page, 'Play');
  await left.asked;
  await press(page, 'Pause');
  await press(page, 'Play');
  await press(page, 'Pause');
  left.letGo();
  await expect.poll(stateOf(page)).toBe('suspended');
  expect(Math.max(...(await blocksOf(page)).map(({ left }) => left), 0)).toBe(0);

  await press(page, 'Play');
  await hears(page, 0.5, 0);
  expect(Math.max(...(await blocksOf(page)).map(({ left }) => left))).toBeLessThan(0.501);
});

test('Next while paused stays paused, and the old track is not heard again', async ({ page }) => {
  await open(page, [LEFT, RIGHT]);
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await press(page, 'Pause');
  await expect.poll(stateOf(page)).toBe('suspended');
  const paused = (await blocksOf(page)).length;

  await press(page, 'Next');
  await expect(track(page)).toHaveText('right');
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  await press(page, 'Play');
  await hears(page, 0, 0.5);
  const after = (await blocksOf(page)).slice(paused + 8); // the last ones of before may come late
  expect(Math.max(...after.map(({ left }) => left))).toBeLessThan(CLICK);
});

test('Next in the moment after Pause does not click', async ({ page }) => {
  await open(page, [LEFT, RIGHT]);
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await page.evaluate(() => {
    for (const name of ['Pause', 'Next']) {
      document.querySelector<HTMLElement>(`[aria-label="${name}"]`)?.click();
    }
  });
  await expect.poll(stateOf(page)).toBe('suspended');
  await expect(track(page)).toHaveText('right');
  await press(page, 'Play');
  await hears(page, 0, 0.5);
  expect(largestStep(await blocksOf(page))).toBeLessThan(CLICK);
});

test('a track that cannot be played is passed over', async ({ page }) => {
  await open(page, [LEFT, RIGHT, BOTH, { ...BOTH, name: 'last', level: [0.5, 0.3] }]);
  await page.route(audioOf(LEFT), (route) => route.fulfill({ status: 404 }));
  await page.route(audioOf(BOTH), (route) => route.fulfill({ body: 'no audio' }));
  await press(page, 'Play');
  await expect(track(page)).toHaveText('right');
  await hears(page, 0, 0.5);

  await press(page, 'Next');
  await hears(page, 0.5, 0.3);
  await expect(track(page)).toHaveText('last');
  await press(page, 'Previous');
  await expect(track(page)).toHaveText('right');
});

test('when no track can be played, the player stands paused, and Play tries again', async ({
  page,
}) => {
  await open(page, [LEFT, RIGHT, BOTH]);
  const asked: string[] = [];
  let there = false;
  await page.route('/api/tracks/*/audio', async (route) => {
    asked.push(route.request().url());
    await (there ? route.fallback() : route.fulfill({ status: 404 }));
  });
  await press(page, 'Play');
  await expect.poll(stateOf(page)).toBe('suspended');
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled();
  await expect(track(page)).not.toBeEmpty();
  expect(new Set(asked).size).toBe(3);
  expect(asked).toHaveLength(3); // each once, and no more

  there = true;
  await press(page, 'Play');
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect.poll(async () => Math.max(...(await levelOf(page)()))).toBeGreaterThan(0.29);
});
