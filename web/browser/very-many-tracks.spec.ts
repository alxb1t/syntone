import { expect, type Page } from '@playwright/test';

import { test } from './app';
import { timeToShow } from './waits';

/**
 * Library with 5,000 tracks, through the server: what only so many show. Each time is the quickest of some tries, as in
 * `many-tracks.spec.ts`. Measured on 4 cores of a cloud machine, and before only the rows near the view had their
 * controls: 300 ms to open (2,200), 130 for all the rows to come back (1,600), 160 to sort (1,600), 35 for a read that
 * nobody asked for (800). The limits, in milliseconds, are between the two, with room for a machine a third as quick.
 */
const TO_OPEN = 1500;
const TO_FIND = 600;
const TO_READ = 300;

const TRIES = 3;
const COUNT = 5000;

test.use({ music: '5000 tracks' });

const filter = (page: Page, name: string) =>
  page.getByRole('main').getByRole('button', { name, exact: true });

/** Of the table, without the roles that Playwright would work out for each of its elements. */
const count = (page: Page, what: string) => page.locator(`tbody ${what}`).count();

/** All of them have their words. */
const isFull = (page: Page, rows = COUNT) => expect.poll(() => count(page, 'th')).toBe(rows);

test('with 5,000 tracks the page opens without a long wait, and only some rows have controls', async ({
  page,
}) => {
  const times: number[] = [];
  for (let i = 0; i < TRIES; i++) {
    await page.goto('/library');
    const hasRows = () => document.querySelector('tbody tr th') && performance.now();
    times.push(Number(await (await page.waitForFunction(hasRows)).jsonValue()));
    expect(await count(page, 'tr')).toBe(COUNT); // the scroll bar is right from the start
    await isFull(page);
  }
  expect(Math.min(...times)).toBeLessThan(TO_OPEN);
  expect(await count(page, 'tr:has(button)')).toBeLessThan(150);
  await page.evaluate(() => {
    scrollTo(0, document.documentElement.scrollHeight / 2);
  });
  await expect.poll(() => count(page, 'tr:nth-child(2490) button')).toBe(4);
  expect(await count(page, 'tr:has(button)')).toBeLessThan(150);
});

test('it filters and sorts them without one', async ({ page }) => {
  await page.goto('/library');
  const [fewer, all, sorted]: [number[], number[], number[]] = [[], [], []];
  for (let i = 0; i < TRIES; i++) {
    await isFull(page);
    fewer.push(await timeToShow(filter(page, 'Cinematic')));
    await isFull(page, 1666);
    all.push(await timeToShow(filter(page, 'Any category')));
    await isFull(page);
    sorted.push(await timeToShow(filter(page, 'Name')));
  }
  expect(Math.min(...fewer), 'a category').toBeLessThan(TO_FIND);
  expect(Math.min(...all), 'any category').toBeLessThan(TO_FIND);
  expect(Math.min(...sorted), 'sorted by name').toBeLessThan(TO_FIND);
});

test('the read that follows a like does not hold the page', async ({ page }) => {
  // By the browser's own count, which has only what takes 50 ms or more.
  await page.addInitScript(() => {
    const held: number[] = [];
    new PerformanceObserver((list) => {
      held.push(...list.getEntries().map(({ duration }) => duration));
    }).observe({ type: 'longtask' });
    Object.assign(window, { held });
  });
  await page.goto('/library');
  await isFull(page);
  const held = () =>
    page.evaluate(async () => {
      const drawn = () =>
        new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
      for (let i = 0; i < 3; i++) await drawn();
      const { held } = window as unknown as { held: number[] };
      return Math.max(0, ...held.splice(0));
    });
  const like = page.locator('tbody button[aria-label^="Like"]').first();
  const reads: number[] = [];
  for (let i = 0; i < TRIES; i++) {
    const read = page.waitForResponse('/api/player');
    await like.click();
    await held();
    await (await read).finished();
    reads.push(await held());
  }
  expect(Math.min(...reads)).toBeLessThan(TO_READ);
});
