import { expect, type Locator } from '@playwright/test';

import { test } from './app';
import { bar } from './music';

/**
 * Library with 500 tracks, through the server. Each time is the quickest of some tries: a machine that is busy with
 * other tests is slow now and then, and a page that is slow by itself is so each time. Measured on 4 cores of a cloud
 * machine, and hardly more with twice as many busy programs beside it: 140 ms to open, 115 to filter or sort. The
 * limits, in milliseconds, leave room for a machine a third as quick.
 */
const TO_OPEN = 1000;
const TO_FIND = 300;
/**
 * A press in the player has no limit in milliseconds, which a slow machine would miss: it is held against bringing
 * all the rows back, on the same machine and in the same minute. It takes a twentieth of that, and took half of it when
 * each press drew all the rows again.
 */
const OF_ALL_ROWS = 0.25;

const TRIES = 5;

test.use({ music: '500 tracks' });

/** How long from a press to the frame that shows what came of it. */
const press = (control: Locator) =>
  control.evaluate(async (control) => {
    const drawn = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
    await drawn();
    const start = performance.now();
    (control as HTMLElement).click();
    await drawn();
    return performance.now() - start;
  });

/** How long the page itself is busy with a press, until all is in its new place. It does not wait for a frame. */
const work = (control: Locator) =>
  control.evaluate(async (control) => {
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
    const start = performance.now();
    (control as HTMLElement).click();
    await new Promise((resolve) => setTimeout(resolve));
    document.body.getBoundingClientRect(); // the browser has to know by now where everything is
    return performance.now() - start;
  });

test('with 500 tracks the page opens without a visible wait', async ({ page }) => {
  const times: number[] = [];
  for (let i = 0; i < TRIES; i++) {
    await page.goto('/library');
    const hasRows = () => document.querySelector('tbody tr') && performance.now();
    times.push(Number(await (await page.waitForFunction(hasRows)).jsonValue()));
    await expect(page.locator('tbody tr')).toHaveCount(500); // they come all at once
  }
  expect(Math.min(...times)).toBeLessThan(TO_OPEN);
});

test('it filters and sorts them without one', async ({ page }) => {
  await page.goto('/library');
  const button = (name: string) =>
    page.getByRole('main').getByRole('button', { name, exact: true });
  const rows = page.locator('tbody tr');
  const [fewer, all, sorted]: [number[], number[], number[]] = [[], [], []];
  for (let i = 0; i < TRIES; i++) {
    fewer.push(await press(button('Cinematic')));
    await expect(rows).toHaveCount(166);
    all.push(await press(button('Any category')));
    await expect(rows).toHaveCount(500);
    sorted.push(await press(button('Name')));
  }
  expect(Math.min(...fewer), 'a category').toBeLessThan(TO_FIND);
  expect(Math.min(...all), 'any category').toBeLessThan(TO_FIND);
  expect(Math.min(...sorted), 'sorted by name').toBeLessThan(TO_FIND);
});

test('a press in the player, and a like, do not wait for the rows', async ({ page }) => {
  // They have none. Without an answer the player goes on waiting for the first one, and tries no other.
  await page.route('/api/tracks/*/audio', () => undefined);
  await page.goto('/library');
  const inBar = (name: string) => bar(page).getByRole('button', { name, exact: true });
  const filter = (name: string) =>
    page.getByRole('main').getByRole('button', { name, exact: true });
  const rows = page.locator('tbody tr');
  const like = page.locator('tbody').getByRole('button', { name: /^Like/ }).first();
  await expect(like).toHaveAttribute('aria-pressed', 'false');
  const [pulses, plays, likes]: [number[], number[], number[]] = [[], [], []];
  const all: number[] = [];
  for (let i = 1; i <= TRIES; i++) {
    pulses.push(await work(inBar(i % 2 ? 'Low' : 'High')));
    plays.push(await work(inBar(i % 2 ? 'Play' : 'Pause')));
    likes.push(await work(like));
    await expect(like).toHaveAttribute('aria-pressed', String(i % 2 === 1));
    await filter('Classical').click();
    await expect(rows).toHaveCount(167);
    all.push(await work(filter('Any category')));
    await expect(rows).toHaveCount(500);
  }
  const limit = Math.min(...all) * OF_ALL_ROWS;
  expect(Math.min(...pulses), 'the pulse').toBeLessThan(limit);
  expect(Math.min(...plays), 'Play and Pause').toBeLessThan(limit);
  expect(Math.min(...likes), 'a like').toBeLessThan(limit);
});

test('the read that follows a like does not hold the page', async ({ page }) => {
  // By the browser's own count, which has only what takes 50 ms or more: with nothing in it, that is 0.
  await page.addInitScript(() => {
    const held: number[] = [];
    new PerformanceObserver((list) => {
      held.push(...list.getEntries().map(({ duration }) => duration));
    }).observe({ type: 'longtask' });
    Object.assign(window, { held });
  });
  await page.goto('/library');
  const held = () =>
    page.evaluate(async () => {
      const drawn = () =>
        new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
      for (let i = 0; i < 3; i++) await drawn();
      const { held } = window as unknown as { held: number[] };
      return Math.max(0, ...held.splice(0));
    });
  const filter = (name: string) =>
    page.getByRole('main').getByRole('button', { name, exact: true });
  const like = page.locator('tbody').getByRole('button', { name: /^Like/ }).first();
  const [reads, all]: [number[], number[]] = [[], []];
  for (let i = 0; i < 3; i++) {
    await filter('Classical').click();
    all.push(await work(filter('Any category')));
    const read = page.waitForResponse('/api/player');
    await like.click();
    await held();
    await (await read).finished();
    reads.push(await held());
  }
  expect(Math.min(...reads)).toBeLessThan(Math.min(...all) * OF_ALL_ROWS);
});
