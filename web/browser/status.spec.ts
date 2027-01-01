import { expect, type Locator, type Page } from '@playwright/test';

import type { News, Offers, Session } from '../src/session/api';
import { test } from './app';
import { answerMake, chooseAsDrawn, NEWS } from './makeServer';
import { gate, give, LEFT } from './music';
import { NO_STOCK, RUNNING } from './sessions';

/**
 * A screen reader reads what a status says when its text changes, and often nothing of a status that is new: so each is
 * in the page before it has something to say.
 */

/** Marks each status in which nothing is said yet. */
const markEmpty = (page: Page) =>
  page.getByRole('status').evaluateAll((all) => {
    for (const one of all) if (!one.textContent) one.setAttribute('data-was', 'empty');
  });

/** One that was there before says it now, and no other. Of what is behind a dialog, a screen reader knows nothing. */
async function isSaidOnce(place: Page | Locator, words: string) {
  const says = place.getByRole('status').filter({ hasText: words });
  await expect(says).toHaveCount(1);
  await expect(says).toHaveAttribute('data-was', 'empty');
}

const offer = (gpu: string, price: number, in_stock: boolean): Offers['offers'][number] => ({
  gpu,
  price,
  in_stock,
  beside: 0,
  kept: 0,
});

test('that the limit is too low', async ({ page }) => {
  await answerMake(page);
  await page.goto('/make');
  await chooseAsDrawn(page);
  const review = page.getByRole('button', { name: 'Review and rent' });
  await markEmpty(page);
  await page.getByLabel('Spend limit').fill('0.05');
  await isSaidOnce(page, 'this batch needs a limit of');
  await page.getByRole('button', { name: /^Raise the limit to/ }).click();
  await expect(review).toBeFocused();
});

test('that the limit, and then the batch, is above the greatest that the server takes', async ({
  page,
}) => {
  await answerMake(page, { news: { ...NEWS, most: { amount: 2, tracks: 6 } } });
  await page.goto('/make');
  await chooseAsDrawn(page);
  const says = page.getByRole('status').filter({ hasText: 'Nothing is rented yet.' });
  await says.evaluate((status) => {
    status.setAttribute('data-was', 'there');
  });
  const note = page.locator('[data-was=there]');
  await page.getByLabel('Spend limit').fill('25');
  await expect(note).toHaveText('The spend limit is at most $2.00.');
  await page.getByLabel('Spend limit').fill('0.25');
  await expect(note).toHaveText('Nothing is rented yet.');
  await page
    .getByRole('article', { name: 'Study in D' })
    .getByRole('button', { name: 'One more' })
    .click();
  await expect(note).toHaveText('A batch has at most 6 tracks: this one has 7.');
});

test('in the confirmation, that only a dearer GPU is free, and why the highest price is none', async ({
  page,
}) => {
  await answerMake(page, {
    offers: [offer('Usual GPU', 0.28, true), offer('Cheap GPU', 0.19, false)],
  });
  await page.goto('/make');
  await chooseAsDrawn(page);
  await page.getByRole('button', { name: 'Review and rent' }).click();
  await markEmpty(page);
  await page.getByLabel('Highest price').fill('0.2');
  const dialog = page.getByRole('dialog');
  await isSaidOnce(dialog, 'No GPU up to this price is free now.');
  await page.getByLabel('Highest price').fill('0.1');
  await isSaidOnce(dialog, 'No GPU costs $0.10 an hour or less.');
  await page.getByLabel('Highest price').fill('30');
  await isSaidOnce(dialog, 'The highest price is at most $5.00.');
});

for (const [what, offers, words] of [
  [
    'only a dearer GPU is free',
    [offer('Taken GPU', 0.25, false), offer('NVIDIA L4', 0.69, true)],
    'No GPU up to this price is free now. The L4 is, at $0.69 an hour.',
  ],
  [
    'none is so cheap',
    [offer('NVIDIA L4', 0.69, false)],
    'No GPU costs $0.30 an hour or less. The cheapest costs $0.69.',
  ],
] as const) {
  // The dialog comes with these words, so they are no change that a status tells: they describe it.
  test(`a confirmation that opens when ${what} is read out with that`, async ({ page }) => {
    await answerMake(page, { offers: [...offers] });
    await page.goto('/make');
    await chooseAsDrawn(page);
    await page.getByRole('button', { name: 'Review and rent' }).click();
    const dialog = page.getByRole('dialog', { name: 'Rent a GPU and make 6 tracks' });
    await expect(dialog).toHaveAccessibleDescription(words);
  });
}

test('why a new prompt cannot be added', async ({ page }) => {
  await answerMake(page);
  await page.goto('/make');
  await expect(page.getByLabel('Tempo, bpm')).toBeVisible();
  await markEmpty(page);
  await page.getByLabel('Tempo, bpm').fill('300');
  await isSaidOnce(page, 'A tempo is 40 to 180 bpm.');
});

/** The same, but for the changes of its session. */
const but = (news: News, changes: Partial<Session>): News => ({
  ...news,
  session: news.session && { ...news.session, ...changes },
});
const ENDED = but(RUNNING, { state: 'released', ending: 'stopped', over: true });
const MEASURING = but(RUNNING, { state: 'released', ending: 'stopped' });
const PILLS = {
  waiting: 'Waiting for a GPU',
  running: 'GPU running',
  released: 'GPU released',
  unconfirmed: 'Release not confirmed',
};

for (const [what, before, after, words] of [
  [
    'that no GPU is free',
    but(NO_STOCK, { tries: 0 }),
    NO_STOCK,
    'Waiting for a free GPUAll GPUs up to $0.30 an hour are taken now',
  ],
  [
    'why the last try to rent failed',
    but(NO_STOCK, { tries: 0 }),
    but(NO_STOCK, { why_none: 'RunPod refused the request.' }),
    'The last try failedRunPod refused the request.',
  ],
  [
    'that the lid stays open, once a GPU is rented',
    NO_STOCK,
    RUNNING,
    'Keep the lid open until the GPU is released.',
  ],
  [
    'that a session is given up',
    NO_STOCK,
    but(NO_STOCK, { ending: 'given up' }),
    'Ending the session.',
  ],
  [
    'what is still done, once it can be written again',
    but(MEASURING, { why_not_over: 'The disk is full.' }),
    MEASURING,
    'Measuring what was copied.',
  ],
  ['how a session ended', RUNNING, ENDED, 'StoppedKept1 track'],
  [
    'that the provider is asked for the release again',
    { ...NEWS, release: { ...NEWS.release, unconfirmed: true } },
    { ...NEWS, release: { ...NEWS.release, unconfirmed: true, asking: true } },
    'Asking the provider.',
  ],
  [
    'that a release is confirmed after all',
    { ...RUNNING, release: { ...NEWS.release, unconfirmed: true } },
    ENDED,
    'GPU released',
  ],
] as const) {
  test(what, async ({ page }) => {
    const { said } = await answerMake(page, { news: before });
    await page.goto('/make');
    const state = before.release.unconfirmed ? 'unconfirmed' : before.session?.state;
    await expect(page.getByRole('link', { name: PILLS[state ?? 'waiting'] })).toBeVisible();
    await markEmpty(page);
    said.news = after;
    await isSaidOnce(page, words);
  });
}

for (const place of ['listen', 'library']) {
  test(`on ${place}, that the library cannot be read`, async ({ page }) => {
    await give(page, [LEFT]);
    const { free, letGo } = gate();
    await page.route('/api/player', async (route) => {
      await free;
      await route.fulfill({ status: 500 });
    });
    await page.goto(`/${place}`);
    await expect(page.getByRole('main')).toBeVisible();
    await markEmpty(page);
    letGo();
    await isSaidOnce(page, 'The library cannot be read.');
  });
}
