import { expect, type Locator, type Page } from '@playwright/test';

import { test } from './app';
import { useTestFonts } from './fonts';
import { coloursAt, differences, leaveOutPlace, openFrame } from './frames';
import { catchFades, holdAt, settle } from './motion';
import { changeTo, give, noChance, playOffline, press, type Tone, track } from './music';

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
  await catchFades(page);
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
  await leaveOutPlace(page);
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

/** Where each field is, in pixels from the middle of its way, across and down. */
const places = (page: Page) =>
  page.evaluate(() => {
    const fields = document.getAnimations().flatMap(({ effect }) => {
      const isSway = effect?.getTiming().iterations === Infinity;
      return isSway && effect instanceof KeyframeEffect ? [effect.target as HTMLElement] : [];
    });
    return [...new Set(fields)].flatMap((field) => {
      const { translate, transform } = getComputedStyle(field);
      const across = (parseFloat(translate) / 100) * field.offsetWidth;
      return [across, new DOMMatrix(transform).m42];
    });
  });

/** From here on the page's own time goes on only when the test says so. That of its animations is not held. */
async function holdTime(page: Page) {
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
}

for (const { width, height, times } of [
  { width: 1360, height: 1040, times: 7 },
  { width: 2560, height: 1440, times: 10 },
]) {
  test(`at ${String(width)} × ${String(height)} the fields move some ${String(times)} times a second, by half a pixel at the most`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.clock.install();
    await openListen(page, [LANTERN]);
    await press(page, 'Play');
    await expect.poll(swaying(page)).toBe(10);
    await holdTime(page);
    const first = await places(page);
    expect(first).toHaveLength(10);
    await page.screenshot(); // some refreshes later, which move nothing
    expect(await places(page)).toEqual(first);

    let [before, steps, largest] = [first, 0, 0];
    for (let time = 0; time < 2000; time += 20) {
      await page.clock.runFor(20);
      const now = await places(page);
      const step = Math.max(...now.map((place, i) => Math.abs(place - (before[i] ?? NaN))));
      if (step > 0) steps++;
      largest = Math.max(largest, step);
      before = now;
    }
    expect(Math.abs(steps - 2 * times)).toBeLessThanOrEqual(2);
    expect(largest).toBeLessThanOrEqual(0.5);
    // They have all moved on, by what the rule says for 2 seconds.
    const moved = before.map((place, i) => Math.abs(place - (first[i] ?? NaN)));
    expect(Math.min(...moved)).toBeGreaterThan(0);
    expect(Math.max(...moved)).toBeGreaterThan(largest * 8);
  });
}

test('paused, the background fades in 1.2 s to 25 % of its saturation and 70 % of its brightness', async ({
  page,
}) => {
  await openListen(page, [LANTERN]);
  await press(page, 'Play');
  await settle(page);
  const playing = await colours(page);

  await press(page, 'Pause');
  expect(new Set(await holdAt(page, 0))).toEqual(new Set([1200])); // the clock's too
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
    const steps = [];
    for (const time of [1000, 2000, 3000]) {
      expect(await holdAt(page, time)).toContain(4000);
      steps.push(await colours(page));
    }
    await settle(page);
    await expect.poll(pictures(page)).toBe(1);
    const to = await colours(page);
    expect(apart(from, to)).toBeGreaterThan(10);
    for (const [i, step] of steps.entries()) {
      const mixed = from.map((colour, spot) =>
        colour.map((value, k) => value + (((to[spot]?.[k] ?? NaN) - value) * (i + 1)) / 4),
      );
      expect(apart(step, mixed), `after ${String(i + 1)} s`).toBeLessThanOrEqual(2);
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
    await holdAt(page, 1000);
    expect(await pictures(page)()).toBe(Math.min(i + 2, 3));
    if (i > 1) expect(apart(await colours(page), before)).toBeLessThanOrEqual(1);
  }
  await expect(async () => {
    await settle(page);
    expect(await pictures(page)()).toBe(1);
    expect(apart(await colours(page), glass)).toBeLessThanOrEqual(1);
  }).toPass();
});

test('another category changes the hue of the picture that is there, and nothing else', async ({
  page,
}) => {
  await openListen(page, [GLASS]);
  await press(page, 'Play');
  /** The five fields: where they are, in which shape and how far on their way, and their hues. */
  const fields = () =>
    page.evaluate(() => {
      const those = [...document.querySelectorAll<HTMLElement>('main div')].filter(({ style }) =>
        style.background.includes('radial-gradient'),
      );
      const hues = those.map(({ style }) =>
        Number(/oklch\(\S+ \S+ (\S+)/.exec(style.background)?.[1]),
      );
      const rest = those.map(({ style, parentElement }) => [
        style.background.replace(/(oklch\(\S+ \S+) \S+/g, '$1'),
        style.transform,
        parentElement?.getAttribute('style'),
        parentElement?.getAnimations().map(({ currentTime }) => Number(currentTime)),
      ]);
      return { hues, rest };
    });
  for (const kind of ['Cinematic', 'Classical'] as const) {
    await page.evaluate(() => {
      for (const animation of document.getAnimations()) {
        animation.pause();
        animation.currentTime = 7000;
      }
    });
    const before = await fields();
    expect(before.hues).toHaveLength(5);
    await changeTo(page, [{ ...GLASS, category: kind }]);
    await expect(page.getByRole('main')).toContainText(kind);
    const after = await fields();
    expect(after.rest).toEqual(before.rest);
    const turned = kind === 'Cinematic' ? 285 - 200 : 25 - 285 + 360;
    for (const [i, hue] of after.hues.entries()) {
      expect((hue - (before.hues[i] ?? NaN) + 360) % 360).toBeCloseTo(turned, 1);
    }
  }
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
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(pictures(page)).toBe(1);
  expect(await swaying(page)()).toBe(0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect.poll(swaying(page)).toBe(10);
});

test('at 1024 all of Listen fits, after ten hours and with a long name too', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await page.addInitScript(() => {
    const sitting = { played: 10 * 3600 + 24 * 60 + 8, last: Date.now() };
    localStorage.setItem('syntone.sitting', JSON.stringify(sitting));
  });
  await openListen(page, [tone('The long corridor behind the second light')]);
  await useTestFonts(page);
  const size = await page.evaluate(() => {
    const { scrollWidth, scrollHeight } = document.documentElement;
    return [scrollWidth, scrollHeight];
  });
  expect(size).toEqual([1024, 700]);
  const boxOf = async (part: Locator) => {
    const box = await part.boundingBox();
    if (!box) throw new Error('it is not there');
    return box;
  };
  const clock = page.getByRole('timer');
  await expect(clock).toHaveText('10:24:08');
  const width = await clock.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getBoundingClientRect().width;
  });
  expect((await boxOf(clock)).x + width).toBeLessThan((await boxOf(track(page))).x);
});
