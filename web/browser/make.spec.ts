import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { expect, type Locator, type Page } from '@playwright/test';

import type { News, Preset } from '../src/session/api';
import { serve, test as base } from './app';
import { judge, toJudge } from './audition';

/** The app in practice mode, with a clock so quick that a session takes seconds: 200 in each real one. */
const test = base.extend<object, { folder: string; speed: string }>({
  speed: ['200', { scope: 'worker' }],
  folder: [
    // eslint-disable-next-line no-empty-pattern -- Playwright reads the names a fixture needs here
    async ({}, use) => {
      const folder = await mkdtemp(join(tmpdir(), 'syntone-'));
      await use(folder);
      await rm(folder, { recursive: true });
    },
    { scope: 'worker' },
  ],
  server: [
    async ({ folder, speed }, use) => {
      const settings = { SYNTONE_PRACTICE: '1', SYNTONE_PRACTICE_SPEED: speed };
      await serve(join(folder, 'music'), use, settings);
    },
    { scope: 'worker' },
  ],
});

/**
 * So long a session may take until its last track is measured. The clock does not quicken that: it takes a moment, but
 * where other work has the processor it takes most of a minute.
 */
const SESSION = { timeout: 90_000 };
test.describe.configure({ timeout: 120_000 });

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
  await expect(page.getByRole('heading', { name: 'Session' })).toBeFocused();
  await expect(pill).toHaveText(/GPU running/);
  const facts =
    /^Audition0 of 3 heard3 tracks made in \d+:\d\d for \$0\.\d\d\. GPU released at \d\d:\d\d\.$/;
  await expect(auditioned(page).locator('header')).toHaveText(facts, SESSION);
  await expect(page).toHaveURL(/make\/audition$/);
  await expect(auditioned(page).getByRole('heading', { name: 'Audition' })).toBeFocused();
  // Its price goes by the quick clock, so it depends on how long the machine took. The pill says the same one.
  const [cost = 'none'] =
    /\$0\.\d\d/.exec(await auditioned(page).locator('header').innerText()) ?? [];
  await expect(pill).toContainText(`GPU released ${cost} spent`);
  const made = database.prepare('SELECT name FROM tracks ORDER BY id').all();
  expect(made).toHaveLength(3);
  const cards = page.getByRole('group', { name: 'Tracks' });
  for (const { name } of made) await expect(cards).toContainText(String(name));
  database.close();
  expect(await readdir(folder)).toEqual(['music-practice']);

  await page.getByRole('navigation').getByRole('link', { name: 'Make' }).click();
  await expect(page.getByRole('checkbox', { name: 'Glass grid' })).not.toBeChecked();
  await expect(page.getByRole('region', { name: '3 tracks are new' })).toBeVisible();
  await expect(pill).toHaveText(/GPU released/);
  await judgeAll(page);
  await expect(pill).toHaveText(/GPU idle/);
  await expect(page.getByRole('region', { name: '3 tracks are new' })).toHaveCount(0);
});

const auditioned = (page: Page) => page.getByRole('main', { name: 'Audition' });

async function judgeAll(page: Page) {
  for (const { id } of await toJudge(page)) await judge(page, id, 'kept');
}

/** Goes there with Tab. */
async function reach(page: Page, part: Locator) {
  const isThere = () => part.evaluate((element) => element === document.activeElement);
  for (let time = 0; time < 100 && !(await isThere()); time++) await page.keyboard.press('Tab');
  await expect(part).toBeFocused();
}

test('six tracks are asked for, auditioned and judged without the mouse, and more are made', async ({
  page,
  folder,
}) => {
  const database = new DatabaseSync(join(folder, 'music-practice/syntone.db'));
  database.exec('UPDATE presets SET length = 10');
  database.close();
  await page.goto('/make');
  await judgeAll(page);
  await page.request.put('/api/practice', { data: { chosen: 'A normal run' } });
  const press = async (part: Locator, key = 'Enter') => {
    await reach(page, part);
    await page.keyboard.press(key);
  };
  await press(page.getByRole('checkbox', { name: 'Glass grid' }), 'Space');
  const glass = page.getByRole('article', { name: 'Glass grid' });
  for (let more = 1; more < 5; more++) await press(glass.getByRole('button', { name: 'One more' }));
  await press(page.getByRole('checkbox', { name: 'Lantern hours' }), 'Space');
  await press(page.getByRole('button', { name: 'Review and rent' }));
  await press(page.getByRole('button', { name: /^Rent now/ }));

  const heard = auditioned(page).locator('header');
  await expect(heard).toContainText('0 of 6 heard', SESSION);
  for (const [index, key] of ['l', 'k', 'x', 'l', 'k'].entries()) {
    await page.keyboard.press(key);
    await expect(heard).toContainText(`${String(index + 1)} of 6 heard`);
  }
  await expect(pill(page, /GPU released/)).toBeVisible();
  await page.keyboard.press('l');
  await expect(pill(page, /GPU idle/)).toBeVisible();
  await page.keyboard.press('z');
  await expect(pill(page, /GPU released/)).toBeVisible();
  await page.keyboard.press('x');
  await expect(pill(page, /GPU idle/)).toBeVisible();

  await press(page.getByRole('button', { name: 'Make more' }));
  await expect(page.getByRole('heading', { name: 'Presets' })).toBeFocused();
  await expect(page.getByRole('complementary')).toContainText('Tick a preset');
});

/** Chooses so many tracks of one preset, each as long as said, and a scenario of practice. */
async function choose(
  page: Page,
  folder: string,
  scenario: string,
  { count = 1, length = 10, limit = '0.25' } = {},
) {
  const database = new DatabaseSync(join(folder, 'music-practice/syntone.db'));
  database.exec(`UPDATE presets SET length = ${String(length)}`);
  database.close();
  await page.goto('/make');
  await page.getByRole('radio', { name: scenario }).check();
  await page.getByRole('checkbox', { name: 'Glass grid' }).check();
  for (let more = 1; more < count; more++) {
    await page
      .getByRole('article', { name: 'Glass grid' })
      .getByRole('button', { name: 'One more' })
      .click();
  }
  await page.getByLabel('Spend limit', { exact: true }).fill(limit);
}

async function confirm(page: Page) {
  await page.getByRole('button', { name: 'Review and rent' }).click();
  await page.getByRole('button', { name: /^Rent now/ }).click();
}

async function rent(...batch: Parameters<typeof choose>) {
  await choose(...batch);
  await confirm(batch[0]);
}

const pill = (page: Page, words: RegExp) =>
  page.getByRole('banner').getByRole('link', { name: words });
const end = (page: Page, title: string) => page.getByRole('region', { name: title });

/** Leaves the summary, so that the next test of this worker begins as this one did. */
async function leave(page: Page) {
  await page.getByRole('button', { name: /^Make (more|the missing)/ }).click();
  await judgeAll(page);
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
  await expect(end(again, 'Stopped')).toContainText('Kept', { timeout: 60_000 });
  await leave(again);
});

test('at the spend limit that was typed the session ends itself', async ({ page, folder }) => {
  await rent(page, folder, 'The spend limit', { count: 2, limit: '0.05' });

  await expect(end(page, 'The spend limit was reached')).toContainText('GPUReleased at', SESSION);
  await expect(pill(page, /GPU released \$0\.0[45] spent/)).toBeVisible();
  await leave(page);
});

test('a limit above the greatest that the server names is not reviewed, nor taken by the server', async ({
  page,
}) => {
  await page.goto('/make');
  const { most } = (await (await page.request.get('/api/session')).json()) as News;
  const presets = (await (await page.request.get('/api/presets')).json()) as Preset[];
  await page.getByRole('checkbox', { name: 'Glass grid' }).check();
  const limit = page.getByLabel('Spend limit', { exact: true });
  await expect(limit).toHaveAttribute('max', String(most.amount));
  const review = page.getByRole('button', { name: 'Review and rent' });
  await expect(review).toBeEnabled();

  await limit.fill('25'); // a slip of the hand for 0.25
  const greatest = `$${most.amount.toFixed(2)}`;
  await expect(page.getByRole('complementary')).toContainText(
    `The spend limit is at most ${greatest}.`,
  );
  await expect(review).toBeDisabled();

  // What the page does not send, another program can.
  const asked = presets.map(({ name, ...preset }) => ({ ...preset, preset: name, count: 1 }));
  const batch = { limit: 0.25, highest_price: 0.3, tracks: asked.slice(0, 1) };
  const start = (data: object) => page.request.post('/api/session', { data });
  expect((await start({ ...batch, limit: 25 })).status()).toBe(422);
  const tooMany = Array.from({ length: most.tracks + 1 }, () => batch.tracks[0]);
  expect((await start({ ...batch, tracks: tooMany })).status()).toBe(422);
  await expect(pill(page, /GPU idle/)).toBeVisible();
});

test('without stock it can be given up, nothing was rented, and the batch is there again', async ({
  page,
  folder,
}) => {
  await rent(page, folder, 'No stock, given up', { count: 3, limit: '0.40' });
  await expect(page.getByRole('heading', { name: 'Waiting for a free GPU' })).toBeVisible();
  await expect(pill(page, /Waiting for a GPU nothing rented/)).toBeVisible();

  await page.getByRole('button', { name: 'Give up' }).focus();
  await page.keyboard.press('Enter');

  await expect(page.getByRole('heading', { name: 'Presets' })).toBeFocused();
  await expect(pill(page, /GPU idle/)).toBeVisible();
  await expect(page.getByRole('complementary')).toContainText('Glass grid3 tracks');
  await expect(page.getByLabel('Spend limit', { exact: true })).toHaveValue('0.40');
});

test('given up after a reload, the batch is there again too', async ({ page, folder }) => {
  await rent(page, folder, 'No stock, given up', { count: 3 });
  await expect(page.getByRole('heading', { name: 'Waiting for a free GPU' })).toBeVisible();
  await page.reload();

  await page.getByRole('button', { name: 'Give up' }).click();

  await expect(page.getByRole('heading', { name: 'Presets' })).toBeFocused();
  await expect(page.getByRole('complementary')).toContainText('Glass grid3 tracks');
});

test('once there is stock again it goes on by itself', async ({ page, folder }) => {
  await rent(page, folder, 'No stock, then a GPU');

  await expect(auditioned(page)).toContainText('1 track made in', SESSION);
  await judgeAll(page);
});

test('after a failed batch the track that was made is auditioned, and the missing ones are chosen', async ({
  page,
  folder,
  server,
}) => {
  await page.goto('/make');
  await judgeAll(page);
  await rent(page, folder, 'A track fails', { count: 3 });
  await expect(end(page, 'Failed on track 2 of 3')).toContainText('Kept1 track,', SESSION);
  await page.reload(); // the summary stays until it is left
  await page.getByRole('button', { name: 'Audition 1 track' }).click();
  await expect(auditioned(page)).toContainText('0 of 1 heard1 track made in');

  // Left halfway, it is there to go on with, also after a restart.
  await page.getByRole('link', { name: 'Listen' }).click();
  await server.restart();
  await expect(pill(page, /GPU released/)).toBeVisible();
  await page.getByRole('navigation').getByRole('link', { name: 'Make' }).click();
  await expect(page.getByRole('complementary')).toContainText('Glass grid2 tracks');
  await page.getByRole('button', { name: 'Audition 1 track' }).click();
  await expect(auditioned(page)).toContainText('0 of 1 heard');
  await page.keyboard.press('l');
  await expect(pill(page, /GPU idle/)).toBeVisible();
  await page.getByRole('button', { name: 'Make more' }).click();

  await expect(page.getByRole('heading', { name: 'Presets' })).toBeFocused();
  await expect(page.getByRole('complementary')).toContainText('Glass grid2 tracks');
});

test('what a failure left out is chosen again as it was asked for, also after a reload', async ({
  page,
  folder,
}) => {
  await choose(page, folder, 'A track fails', { count: 3 });
  const glass = page.getByRole('article', { name: 'Glass grid' });
  await glass.getByRole('button', { name: 'Edit for this run' }).click();
  await glass.getByRole('textbox').fill('brighter than usual');
  await page.getByLabel('New prompt', { exact: true }).fill('rain on a roof');
  await page.getByRole('button', { name: 'Add to the batch' }).click();
  await confirm(page);

  const failed = end(page, 'Failed on track 2 of 4');
  await expect(failed).toContainText('The model ran out of memory.', SESSION);
  await expect(failed).toContainText('Kept1 track,');
  await expect(pill(page, /GPU released/)).toBeVisible();
  const rows = page.getByRole('list', { name: 'Tracks' }).getByRole('listitem');
  await expect(rows).toHaveText([/new$/, /failed$/, /not made$/, /not made$/]);

  await page.reload();
  await page.getByRole('button', { name: 'Make the missing 3' }).click();

  await expect(page.getByRole('heading', { name: 'Presets' })).toBeFocused();
  await expect(glass.getByRole('textbox')).toHaveValue('brighter than usual');
  await expect(page.getByRole('article', { name: 'New prompt 1' })).toContainText('rain on a roof');
  await expect(page.getByRole('complementary')).toContainText(
    'Glass grid, edited2 tracksNew prompt 11 track',
  );
  await judgeAll(page);
  await expect(pill(page, /GPU idle/)).toBeVisible();
});

/** With a clock as quick as in `make practice`: what the page is to show meanwhile stays for a minute. */
const unhurried = test.extend<object, { speed: string }>({
  speed: ['30', { scope: 'worker' }],
});

unhurried(
  'a release that fails is said on every page until Release again works',
  async ({ page, folder }) => {
    // With this limit the pretend GPU has stopped itself a minute before Syntone's own tries come to an end. The button
    // comes before them.
    await rent(page, folder, 'A release fails', { limit: '0.05' });
    await page.getByRole('link', { name: 'Listen' }).click();
    await pill(page, /Release not confirmed/).click();
    const notice = page.getByRole('region', { name: 'Release not confirmed' });
    await expect(notice).toContainText('The release of the GPU was not confirmed.');
    await expect(notice).toContainText('Syntone goes on trying to delete it', SESSION);
    const again = notice.getByRole('button', { name: 'Release again' });
    await expect(async () => {
      // It cannot be pressed while the provider is asked, and it is gone once the release is confirmed.
      await again.click({ timeout: 500 }).catch(() => undefined);
      await expect(pill(page, /GPU released/)).toBeVisible({ timeout: 1000 });
    }).toPass(SESSION);

    await expect(auditioned(page)).toContainText('1 track made in', SESSION);
    await judgeAll(page);
  },
);

test('a track that was made is counted on Listen, without a reload', async ({ page, folder }) => {
  await page.goto('/listen');
  const control = page.getByRole('button', { name: /^Everything \d+ tracks?$/ });
  const count = async () => Number(/\d+/.exec(await control.innerText())?.[0]);
  await expect(control).toBeVisible();
  const before = await count();
  await rent(page, folder, 'A normal run', { count: 2 });
  await page.evaluate(() => Object.assign(window, { isSame: true }));
  await page.getByRole('link', { name: 'Listen' }).click();

  await expect.poll(count, SESSION).toBe(before + 2);
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => 'isSame' in window)).toBe(true);
  await page.getByRole('link', { name: 'Make', exact: true }).click();
  await expect(auditioned(page)).toContainText('2 tracks made in');
  await judgeAll(page);
});

test('a preset is saved with a new prompt, and removed again', async ({ page }) => {
  await page.goto('/make');
  await page.getByLabel('New prompt', { exact: true }).fill('rain on a roof');
  await page.getByLabel('Category').selectOption('Cinematic');
  await page.getByPlaceholder('Name').fill('Rain / slow?');
  await page.getByRole('button', { name: 'Add to the batch' }).click();
  const card = page.getByRole('article', { name: 'Rain / slow?' });
  await expect(card.getByRole('checkbox')).toBeChecked();

  await page.reload();
  await expect(card.getByRole('checkbox')).not.toBeChecked();
  await expect(card).toContainText('rain on a roof');
  await card.getByRole('button', { name: 'Remove' }).click();
  await card.getByRole('button', { name: 'Remove?' }).click();
  await expect(card).toBeHidden();

  await page.reload();
  await expect(page.getByRole('article')).toHaveCount(9);
  await expect(card).toBeHidden();
});
