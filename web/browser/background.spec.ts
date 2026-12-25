import { expect, type Page } from '@playwright/test';

import { test } from './app';
import { useTestFonts } from './fonts';
import { coloursAt, differences, openFrame } from './frames';
import { give, noChance, playOffline, press, type Tone, track } from './music';

const tone = (name: string, category = 'Cinematic'): Tone => ({
  name,
  category,
  level: [0, 0],
  length: 60,
});
const LANTERN = { ...tone('Slow Lantern'), liked: true };
/** Nearly the hues that lie furthest apart, so that one picture is not taken for another. */
const GLASS = tone('Glass Harbor', 'Electronic');
const EMBER = tone('Ember', 'Classical');

/** Where nothing but the background is seen. */
const SPOTS = [
  { x: 60, y: 300 },
  { x: 500, y: 760 },
  { x: 900, y: 800 },
  { x: 1300, y: 300 },
];
const colours = (page: Page) => coloursAt(page, SPOTS);

/** How far apart two such lists of colours are, at the value where that is the most. */
const apart = (a: number[][], b: number[][]) =>
  Math.max(...a.flatMap((colour, i) => colour.map((v, k) => Math.abs(v - (b[i]?.[k] ?? NaN)))));

/** The app with these tracks in this order. No sound is made, so no track ends by itself. */
async function openListen(page: Page, tones: Tone[]) {
  await noChance(page);
  await playOffline(page, { sampleRate: 8000, seconds: 1 });
  await give(page, tones);
  await page.goto('/listen');
  await expect(track(page)).toHaveText(tones[0]?.name ?? '');
}

/** How many pictures there are: each has five fields. */
const pictures = (page: Page) => () =>
  page
    .getByRole('main')
    .evaluate(
      (main) =>
        [...main.querySelectorAll('*')].filter((part) =>
          getComputedStyle(part).backgroundImage.includes('radial-gradient'),
        ).length / 5,
    );

/**
 * Holds the background at the start of its sway, as the frame has it when it opens, and all fades at this time, in
 * milliseconds, or ends them. Says how long each fade is.
 */
const holdAt = (page: Page, time: number | 'the end') =>
  page.evaluate((time) => {
    const isSway = ({ effect }: Animation) => effect?.getTiming().iterations === Infinity;
    const all = document.getAnimations();
    const fades = all.filter((animation) => !isSway(animation));
    for (const animation of all) {
      if (time === 'the end' && !isSway(animation)) {
        animation.finish();
      } else {
        animation.pause();
        animation.currentTime = isSway(animation) ? 0 : Number(time);
      }
    }
    return fades.map(({ effect }) => effect?.getComputedTiming().duration);
  }, time);
const settle = (page: Page) => holdAt(page, 'the end');

/** How many of its fields sway, across or down. */
const swaying = (page: Page) => () =>
  page.evaluate(
    () =>
      document
        .getAnimations()
        .filter(
          ({ effect, playState }) =>
            effect?.getTiming().iterations === Infinity && playState === 'running',
        ).length,
  );

test('Listen is frame 07, to the pixel', async ({ page }) => {
  await openFrame(page, '07-web-listen.html');
  // spec.md, section 3: glass is a blur too. The frame leaves it out on the small controls.
  await page.addStyleTag({
    content: `[style*='background: var(--glass)'] { backdrop-filter: blur(20px) }`,
  });
  await settle(page);
  const drawn = await page.screenshot();

  await noChance(page);
  await playOffline(page, { sampleRate: 8000, seconds: 1 }); // the clock stands, though it plays
  await page.addInitScript(() => {
    const played = 1 * 3600 + 24 * 60 + 7;
    localStorage.setItem('syntone.sitting', JSON.stringify({ played, last: Date.now() }));
    localStorage.setItem('syntone.volume', '62');
  });
  await give(page, [tone('one'), LANTERN, tone('three'), tone('four')], {
    category: 'Cinematic',
    mood: 'Calm',
  });
  await page.goto('/listen');
  await useTestFonts(page);
  await press(page, 'Medium');
  await press(page, 'Play');
  await press(page, 'Next'); // so that there is a previous one
  await expect(track(page)).toHaveText('Slow Lantern');
  await page.mouse.move(0, 0);
  await settle(page);
  const built = await page.screenshot();
  // The frame's numbers are rounded, so its rings lie a part of a pixel beside these. All else is the same.
  const all = [{ name: 'the page', x: 0, y: 0, width: 1360, height: 1040 }];
  expect(await differences(page, drawn, built, all, 10)).toEqual([]);
  const betweenRings = [
    { name: 'above', x: 790, y: 60, width: 200, height: 70 },
    { name: 'in the middle of the rings', x: 800, y: 780, width: 180, height: 140 },
    { name: 'at the left', x: 150, y: 800, width: 85, height: 190 },
    { name: 'at the right', x: 1310, y: 860, width: 45, height: 70 },
  ];
  expect(await differences(page, drawn, built, betweenRings)).toEqual([]);
});

test('the background moves only while the music plays, and only on Listen', async ({ page }) => {
  await openListen(page, [LANTERN]);
  await expect.poll(pictures(page)).toBe(1);
  expect(await swaying(page)()).toBe(0); // the page opens paused
  await press(page, 'Play');
  await expect.poll(swaying(page)).toBe(10);
  await press(page, 'Pause');
  await expect.poll(swaying(page)).toBe(0);
  await press(page, 'Play');
  await expect.poll(swaying(page)).toBe(10);

  await page.getByRole('link', { name: 'Library' }).click();
  await expect(page.getByRole('main', { name: 'Library' })).toBeAttached();
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});

test('paused, the background fades in 1.2 s to 25 % of its saturation and 70 % of its brightness', async ({
  page,
}) => {
  await openListen(page, [LANTERN]);
  await press(page, 'Play');
  await settle(page);
  const playing = await colours(page);

  await press(page, 'Pause');
  expect(new Set(await holdAt(page, 0))).toEqual(new Set([1200])); // the clock's too
  expect(apart(await colours(page), playing)).toBeLessThanOrEqual(2);
  await settle(page);
  const paused = playing.map(([r = 0, g = 0, b = 0]) => {
    const grey = 0.213 * r + 0.715 * g + 0.072 * b;
    return [r, g, b].map((value) => (grey + (value - grey) * 0.25) * 0.7);
  });
  expect(apart(await colours(page), paused)).toBeLessThanOrEqual(2);
});

for (const state of ['playing', 'paused']) {
  test(`${state}, one picture fades evenly into the next in 4 s`, async ({ page }) => {
    await openListen(page, [GLASS, EMBER]);
    if (state === 'playing') await press(page, 'Play');
    await settle(page);
    const from = await colours(page);

    await press(page, 'Next');
    await expect(track(page)).toHaveText('Ember');
    expect(await holdAt(page, 0)).toEqual([4000]);
    const steps = [];
    for (const time of [0, 1000, 2000, 3000]) {
      await holdAt(page, time);
      steps.push(await colours(page));
    }
    await settle(page);
    await expect.poll(pictures(page)).toBe(1);
    const to = await colours(page);
    expect(apart(from, to)).toBeGreaterThan(10);
    for (const [i, step] of steps.entries()) {
      const mixed = from.map((colour, spot) =>
        colour.map((value, k) => value + (((to[spot]?.[k] ?? NaN) - value) * i) / 4),
      );
      expect(apart(step, mixed), `after ${String(i)} s`).toBeLessThanOrEqual(2);
    }
  });
}

test('a quick series of Next piles up no pictures, and ends with the one of the last track', async ({
  page,
}) => {
  const others = Array.from({ length: 4 }, (_, i) => tone(`Other ${String(i)}`, 'Classical'));
  await openListen(page, [GLASS]);
  await press(page, 'Play');
  await settle(page);
  const glass = await colours(page);

  await openListen(page, [LANTERN, ...others, GLASS]);
  await press(page, 'Play');
  for (const [i, { name }] of [...others, GLASS].entries()) {
    const before = await colours(page);
    await press(page, 'Next');
    await expect(track(page)).toHaveText(name);
    await holdAt(page, 1000); // however slow the machine is, none is over
    expect(await pictures(page)()).toBe(Math.min(i + 2, 3));
    if (i > 1) expect(apart(await colours(page), before)).toBeLessThanOrEqual(1);
  }
  await expect(async () => {
    await settle(page);
    expect(await pictures(page)()).toBe(1);
    expect(apart(await colours(page), glass)).toBeLessThanOrEqual(1);
  }).toPass();
});

test('with Reduce Motion nothing sways, and one state cuts to the next', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openListen(page, [GLASS, EMBER]);
  const paused = await colours(page);
  await press(page, 'Play');
  const glass = await colours(page);
  expect(apart(glass, paused)).toBeGreaterThan(10);
  await press(page, 'Next');
  await expect.poll(pictures(page)).toBe(1);
  expect(apart(await colours(page), glass)).toBeGreaterThan(10);
  await press(page, 'Pause');
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});

test('Reduce Motion counts from when it is turned on or off, also during a fade', async ({
  page,
}) => {
  await openListen(page, [GLASS, EMBER]);
  await press(page, 'Play');
  await press(page, 'Next');
  await expect.poll(swaying(page)).toBe(20);
  await page.evaluate(() => {
    // The fade does not end by itself before the test does.
    for (const animation of document.getAnimations()) animation.updatePlaybackRate(0.001);
  });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(pictures(page)).toBe(1);
  expect(await swaying(page)()).toBe(0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect.poll(swaying(page)).toBe(10);
});
