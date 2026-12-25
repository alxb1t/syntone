import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { expect, type Page } from '@playwright/test';

import { serve, test as base } from './app';

/** The app in practice mode, with a clock so quick that a session takes seconds. */
const test = base.extend<object, { folder: string }>({
  folder: [
    // eslint-disable-next-line no-empty-pattern -- Playwright reads the names a fixture needs here
    async ({}, use) => {
      const folder = await mkdtemp(join(tmpdir(), 'syntone-'));
      await use(folder);
      await rm(folder, { recursive: true });
    },
    { scope: 'worker' },
  ],
  app: [
    async ({ folder }, use) => {
      const settings = { SYNTONE_PRACTICE: '1', SYNTONE_PRACTICE_SPEED: '200' };
      await serve(join(folder, 'music'), use, settings);
    },
    { scope: 'worker' },
  ],
});

test('a batch is ticked, reviewed, confirmed and made, and the GPU is released', async ({
  page,
  folder,
}) => {
  // Tracks of 10 seconds, so that they are measured in a moment.
  const database = new DatabaseSync(join(folder, 'music-practice/syntone.db'));
  database.exec('UPDATE presets SET length = 10');
  await page.goto('/make');
  const pill = page.getByRole('banner').getByRole('link', { name: /PRACTICE/ });
  await expect(pill).toHaveText(/GPU idle/);

  await page.getByRole('checkbox', { name: 'Glass grid' }).check();
  await page.getByRole('checkbox', { name: 'Lantern hours' }).check();
  const glass = page.getByRole('article', { name: 'Glass grid' });
  await glass.getByRole('button', { name: 'One more' }).click();
  await page.getByRole('button', { name: 'Review and rent' }).click();

  const dialog = page.getByRole('dialog', { name: 'Rent a GPU and make 3 tracks' });
  await expect(dialog.getByRole('button', { name: 'Back' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Review and rent' }).click();
  await expect(pill).toHaveText(/GPU idle/);
  await dialog.getByRole('button', { name: /^Rent now, about \$0.03, limit \$0.25$/ }).click();

  await expect(page.getByRole('list', { name: 'Session' })).toBeVisible();
  await expect(pill).toHaveText(/GPU running/);
  await expect(page.getByText(/^3 tracks made in .* GPU released at/)).toBeVisible({
    timeout: 30_000,
  });
  await expect(pill).toHaveText(/GPU released.*spent/);
  const made = database.prepare('SELECT name FROM tracks ORDER BY id').all();
  expect(made).toHaveLength(3);
  for (const { name } of made) await expect(page.getByText(String(name))).toBeVisible();
  database.close();
  expect(await readdir(folder)).toEqual(['music-practice']);

  await page.getByRole('button', { name: 'Make more' }).click();
  await expect(page.getByRole('checkbox', { name: 'Glass grid' })).toBeVisible();
  await expect(pill).toHaveText(/GPU idle/);
});

/** Rents for so many tracks of one preset, each as long as said, with a scenario of practice. */
async function rent(
  page: Page,
  folder: string,
  scenario: string,
  { count = 1, length = 10 }: { count?: number; length?: number } = {},
) {
  const database = new DatabaseSync(join(folder, 'music-practice/syntone.db'));
  database.exec(`UPDATE presets SET length = ${String(length)}`);
  database.close();
  await page.goto('/make');
  await page.getByRole('radio', { name: scenario }).check();
  await page.getByRole('checkbox', { name: 'Glass grid' }).check();
  for (let more = 1; more < count; more++) {
    await page.getByRole('button', { name: 'One more' }).click();
  }
  await page.getByRole('button', { name: 'Review and rent' }).click();
  await page.getByRole('button', { name: /^Rent now/ }).click();
}

const pill = (page: Page, words: RegExp) =>
  page.getByRole('banner').getByRole('link', { name: words });
const end = (page: Page, title: string) => page.getByRole('region', { name: title });

/** Leaves the summary, so that the next test of this worker begins as this one did. */
async function leave(page: Page) {
  await page.getByRole('button', { name: 'Make more' }).click();
  await expect(pill(page, /GPU idle/)).toBeVisible();
}

test('closing the tab changes nothing, and Stop now ends it', async ({ page, folder, context }) => {
  await rent(page, folder, 'Stop now', { count: 5, length: 600 });
  await expect(pill(page, /GPU running/)).toBeVisible();
  await page.close();

  const again = await context.newPage();
  await again.goto('/make');
  await expect(again.getByRole('list', { name: 'Session' })).toBeVisible();
  await expect(pill(again, /GPU running/)).toBeVisible();
  await again.getByRole('button', { name: 'Stop now' }).click();

  await expect(pill(again, /GPU released/)).toBeVisible();
  await expect(end(again, 'Stopped')).toContainText('of 5 tracks made', { timeout: 60_000 });
  await leave(again);
});

test('without stock it can be given up, and nothing was rented', async ({ page, folder }) => {
  await rent(page, folder, 'No stock, given up');
  await expect(page.getByRole('heading', { name: 'No GPU in stock' })).toBeVisible();
  await expect(pill(page, /Waiting for a GPU nothing rented/)).toBeVisible();

  await page.getByRole('button', { name: 'Give up' }).click();

  await expect(end(page, 'Given up')).toContainText('Nothing was rented');
  await expect(pill(page, /GPU idle/)).toBeVisible();
  await leave(page);
});

test('a release that fails is said on every page until Release again works', async ({
  page,
  folder,
}) => {
  await rent(page, folder, 'A release fails once');
  await page.getByRole('link', { name: 'Listen' }).click();
  await pill(page, /Release not confirmed/).click();
  await page.getByRole('button', { name: 'Release again' }).click();

  await expect(pill(page, /GPU released/)).toBeVisible();
  await expect(end(page, 'Done')).toContainText('1 track made', { timeout: 30_000 });
  await leave(page);
});
