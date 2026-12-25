import { expect, type Page } from '@playwright/test';

import { test } from './app';
import { bar, BOTH, control, give, hears, LEFT, noChance, open, press, RIGHT } from './music';

/** Finding a track in the table of Library. */

const TONES = [
  { ...LEFT, category: 'Cinematic', tempo: 90, made_at: '2026-12-18T12:00:00Z' },
  { ...RIGHT, mood: 'Driving', tempo: null, made_at: '2026-12-17T12:00:00Z', liked: true },
  { ...BOTH, category: 'Cinematic', tempo: 60, made_at: '2026-12-16T12:00:00Z', liked: true },
];

const rows = (page: Page) => page.getByRole('rowheader');
const heading = (page: Page, name: string) => page.getByRole('columnheader', { name });
const chip = (page: Page, name: string) =>
  page.getByRole('main').getByRole('button', { name, exact: true });
const place = (page: Page, name: string) => page.getByRole('link', { name, exact: true }).click();

test('a click on a heading sorts by it, a second one turns the order', async ({ page }) => {
  await give(page, TONES);
  await page.goto('/library');
  await expect(rows(page)).toHaveText(['left', 'right', 'both']);
  await expect(heading(page, 'Made')).toHaveAttribute('aria-sort', 'descending');

  await press(page, 'Tempo');
  await expect(rows(page)).toHaveText(['both', 'left', 'right']);
  await expect(heading(page, 'Tempo')).toHaveAttribute('aria-sort', 'ascending');
  await expect(page.locator('[aria-sort]')).toHaveCount(1);
  await press(page, 'Tempo');
  await expect(rows(page)).toHaveText(['left', 'both', 'right']);
  await expect(heading(page, 'Tempo')).toHaveAttribute('aria-sort', 'descending');

  for (const [name, sorted] of [
    ['Name', ['both', 'left', 'right']],
    ['Category', ['right', 'left', 'both']],
    ['Mood', ['left', 'both', 'right']],
    ['Liked', ['right', 'both', 'left']],
    ['Made', ['left', 'right', 'both']],
    ['Length', ['left', 'right', 'both']],
  ] as const) {
    await press(page, name);
    await expect(rows(page), name).toHaveText([...sorted]);
  }
});

test('the filters combine, with the count of what they leave', async ({ page }) => {
  await give(page, TONES);
  await page.goto('/library');
  const main = page.getByRole('main');
  await expect(main).toContainText('3 tracks');
  await expect(chip(page, 'Any category')).toHaveAttribute('aria-pressed', 'true');
  await expect(chip(page, 'Any mood')).toHaveAttribute('aria-pressed', 'true');

  await press(page, 'Cinematic');
  await expect(rows(page)).toHaveText(['left', 'both']);
  await expect(main).toContainText('2 tracks');
  await expect(chip(page, 'Cinematic')).toHaveAttribute('aria-pressed', 'true');
  await expect(chip(page, 'Any category')).toHaveAttribute('aria-pressed', 'false');
  await press(page, 'Favourites');
  await expect(rows(page)).toHaveText(['both']);
  await expect(main).toContainText('1 track');
  await press(page, 'Driving');
  await expect(rows(page)).toHaveCount(0);
  await expect(main).toContainText('0 tracks');

  await press(page, 'Any category');
  await expect(rows(page)).toHaveText(['right']);
  await press(page, 'Favourites');
  await press(page, 'Any mood');
  await expect(rows(page)).toHaveCount(3);
});

test('a like taken back under Favourites takes the row away', async ({ page }) => {
  await give(page, TONES);
  await page.goto('/library');
  await press(page, 'Favourites');
  await press(page, 'Like right');
  await expect(rows(page)).toHaveText(['both']);
});

test('the filters never change what is listened to, and hold while another page is open', async ({
  page,
}) => {
  const saved: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/selection')) saved.push(request.method());
  });
  await open(page, TONES, { category: 'Cinematic' });
  await press(page, 'Play');
  await hears(page, 0.5, 0);

  await place(page, 'Library');
  await press(page, 'Electronic');
  await press(page, 'Driving');
  await press(page, 'Name');
  await press(page, 'Name');
  await expect(rows(page)).toHaveText(['right']);
  await expect(bar(page)).toContainText('left');
  await hears(page, 0.5, 0);
  await press(page, 'Next');
  await hears(page, 0.3, 0.3); // the next one of the selection, which the table does not show

  await place(page, 'Listen');
  await expect(control(page)).toHaveText('Cinematic 2 tracks');
  await place(page, 'Library');
  await expect(rows(page)).toHaveText(['right']);
  await expect(chip(page, 'Electronic')).toHaveAttribute('aria-pressed', 'true');
  await expect(heading(page, 'Name')).toHaveAttribute('aria-sort', 'descending');
  expect(saved).toEqual([]);

  await page.reload();
  await expect(rows(page)).toHaveCount(3);
  await expect(heading(page, 'Made')).toHaveAttribute('aria-sort', 'descending');
});

test('a selection made on Listen does not filter the table', async ({ page }) => {
  await noChance(page);
  await give(page, TONES, { category: 'Cinematic', mood: 'Calm' });
  await page.goto('/library');
  await expect(rows(page)).toHaveCount(3);
});
