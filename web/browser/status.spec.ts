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

test('in the confirmation, that only a dearer GPU is free, and that none is so cheap', async ({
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

for (const [what, before, after, words] of [
  [
    'that no GPU is free',
    but(NO_STOCK, { tries: 0 }),
    NO_STOCK,
    'Waiting for a free GPUAll GPUs up to $0.30 an hour are taken now',
  ],
  [
    'that a session is given up',
    NO_STOCK,
    but(NO_STOCK, { ending: 'given up' }),
    'Ending the session.',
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
    const pill = before.release.unconfirmed ? 'Release not confirmed' : 'Waiting for a GPU';
    const isShown = before === RUNNING ? 'GPU running' : pill;
    await expect(page.getByRole('link', { name: isShown })).toBeVisible();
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
