import { expect, type Page } from '@playwright/test';

import { test } from './app';
import { useTestFonts } from './fonts';
import { differences, leaveOutPlace, openFrame } from './frames';
import { answerMake, NEWS } from './makeServer';
import {
  bar,
  blocksOf,
  CLICK,
  give,
  hears,
  largestStep,
  LEFT,
  noChance,
  open,
  press,
  stateOf,
  type Tone,
} from './music';

const LANTERN: Tone = {
  name: 'Slow Lantern',
  category: 'Cinematic',
  level: [0.5, 0],
  length: 60,
  liked: true,
};

const boxOf = async (page: Page) => {
  const box = await bar(page).boundingBox();
  if (!box) throw new Error('there is no bar');
  return box;
};

test('the bar is the one of frame 08, to the pixel', async ({ page }) => {
  await openFrame(page, '08-web-library.html');
  const place = await page.locator('footer').boundingBox();
  const drawn = await page.screenshot();

  await noChance(page);
  await give(page, [LEFT, LANTERN]);
  // Over a page that scrolls Chrome draws the same bar on a layer of its own, with other greys at its round edges.
  await answerMake(page, { presets: [] });
  for (const address of ['/library', '/make']) {
    await page.goto(address);
    await useTestFonts(page);
    await press(page, 'Medium');
    await page.getByRole('slider', { name: 'Volume' }).fill('62');
    await press(page, 'Play');
    await press(page, 'Next'); // so that there is a previous one
    await expect(bar(page)).toContainText('Slow Lantern');
    await page.mouse.move(0, 0);
    await leaveOutPlace(page);
    expect(await boxOf(page)).toEqual(place);
    const built = await page.screenshot();
    expect(
      await differences(page, drawn, built, [{ name: address, ...(await boxOf(page)) }]),
    ).toEqual([]);
  }
});

test('Listen has no bar, at whichever of its addresses', async ({ page }) => {
  await give(page, [LANTERN]);
  for (const address of ['/listen', '/listen/']) {
    await page.goto(address);
    await expect(page.getByRole('heading', { name: 'Slow Lantern' })).toBeVisible();
    await expect(bar(page)).toHaveCount(0);
  }
});

test('the bar stays in view over a long page, and covers none of it at the end', async ({
  page,
}) => {
  await give(page, [LANTERN]);
  await page.goto('/library');
  await expect(bar(page)).toBeVisible();
  await page.getByRole('main').evaluate((main) => {
    main.style.minHeight = '3000px';
  });
  expect(await boxOf(page)).toMatchObject({ y: 1040 - 72, height: 72 });

  await page.evaluate(() => {
    scrollTo(0, document.body.scrollHeight);
  });
  const main = await page.getByRole('main').boundingBox();
  expect((main?.y ?? NaN) + (main?.height ?? NaN)).toBeCloseTo((await boxOf(page)).y, 0);
});

test('at 1024 the bar is one line, also with a long name and not for me armed', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await give(page, [{ ...LANTERN, name: 'The long corridor behind the second light' }]);
  await page.goto('/library');
  await useTestFonts(page);
  await press(page, 'Not for me');
  await expect(page.getByRole('button', { name: 'Remove?' })).toBeVisible();
  expect((await boxOf(page)).height).toBe(72);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1024);
});

test('the volume is heard without a click, and kept', async ({ page }) => {
  await open(page, [LEFT]);
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  const volume = page.getByRole('slider', { name: 'Volume' });
  await volume.fill('0');
  await hears(page, 0, 0);
  await volume.fill('100');
  await hears(page, 0.5, 0);
  await volume.fill('50');
  await hears(page, 0.13, 0); // a quarter
  expect(largestStep(await blocksOf(page))).toBeLessThan(CLICK);

  await page.reload();
  await expect(volume).toHaveValue('50');
  await press(page, 'Play');
  await hears(page, 0.13, 0);
  await expect.poll(stateOf(page)).toBe('running');
  expect(Math.max(...(await blocksOf(page)).map(({ left }) => left))).toBeLessThan(0.13);
  await page.getByRole('link', { name: 'Make' }).click();
  await expect(volume).toHaveValue('50');
});

/** Make in practice mode, the longest it gets: every preset ticked. */
async function openLongMake(page: Page) {
  await give(page, [LANTERN]);
  await answerMake(page, { news: { ...NEWS, practice: true } });
  const scenarios = Array.from({ length: 8 }, (_, i) => ({ name: `case ${String(i)}`, says: '' }));
  await page.route('/api/practice', (route) =>
    route.fulfill({ json: { scenarios, chosen: 'case 0' } }),
  );
  await page.goto('/make');
  await expect(page.getByRole('radio')).toHaveCount(8);
  await expect(bar(page)).toBeVisible();
  for (const box of await page.getByRole('checkbox').all()) await box.check();
}

test('beside the presets of Make all of the summary is above the bar, wherever the page is scrolled to', async ({
  page,
}) => {
  await openLongMake(page);
  const last = page.getByRole('radio').last();
  for (const height of [1040, 600]) {
    await page.setViewportSize({ width: 1360, height });
    for (const top of [200, 9999]) {
      await page.evaluate((top) => {
        scrollTo(0, top);
      }, top);
      const before = await page.evaluate(() => scrollY);
      await last.evaluate((radio) => {
        radio.focus();
      });
      for (const part of [last, page.getByRole('button', { name: 'Review and rent' })]) {
        await part.scrollIntoViewIfNeeded();
        const box = await part.boundingBox();
        expect(box?.y).toBeGreaterThan(0);
        expect((box?.y ?? NaN) + (box?.height ?? NaN)).toBeLessThan((await boxOf(page)).y);
      }
      expect(await page.evaluate(() => scrollY)).toBe(before);
    }
  }
});

test('Tab goes to the bar under a long page, and the page stays where it is', async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 700 });
  await openLongMake(page);
  await page.evaluate(() => {
    scrollTo(0, 100);
  });
  const like = page.getByRole('button', { name: 'Like' });
  await like.click();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(like).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(100);

  // What is under the bar comes out from there when the focus goes to it.
  const prompt = page.getByLabel('New prompt', { exact: true });
  const { y } = await boxOf(page);
  expect((await prompt.boundingBox())?.y).toBeGreaterThan(y);
  await prompt.focus();
  const box = await prompt.boundingBox();
  expect((box?.y ?? NaN) + (box?.height ?? NaN)).toBeLessThan(y);
});
