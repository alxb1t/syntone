import { expect } from '@playwright/test';

import { test } from './app';
import { timeToShow } from './waits';

/**
 * Library with 500 tracks, through the server. Each time is the quickest of some tries: a machine that is busy with
 * other tests is slow now and then, and a page that is slow by itself is so each time. Measured on 4 cores of a cloud
 * machine: 140 ms to open, 45 to filter or sort. The limits, in milliseconds, leave room for a machine a third as quick.
 * 5,000 tracks: `very-many-tracks.spec.ts`. That a press in the player, and a like, draw no other row: `Library.test.tsx`.
 */
const TO_OPEN = 1000;
const TO_FIND = 300;
const TRIES = 5;

test.use({ music: '500 tracks' });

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
    fewer.push(await timeToShow(button('Cinematic')));
    await expect(rows).toHaveCount(166);
    all.push(await timeToShow(button('Any category')));
    await expect(rows).toHaveCount(500);
    sorted.push(await timeToShow(button('Name')));
  }
  expect(Math.min(...fewer), 'a category').toBeLessThan(TO_FIND);
  expect(Math.min(...all), 'any category').toBeLessThan(TO_FIND);
  expect(Math.min(...sorted), 'sorted by name').toBeLessThan(TO_FIND);
});
