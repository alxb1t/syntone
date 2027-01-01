import { expect, type Page, type Request } from '@playwright/test';

import { test } from './app';
import { answerMake, chooseAsDrawn, drawnPreset, EDITED } from './makeServer';
import { gate } from './music';
import { RUNNING } from './sessions';

/** Make with the batch of frame 09, and its confirmation open. */
async function review(page: Page, changes: Parameters<typeof answerMake>[1] = {}) {
  const server = await answerMake(page, changes);
  await page.goto('/make');
  await chooseAsDrawn(page);
  await page.getByRole('button', { name: 'Review and rent' }).click();
  return server;
}

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Rent a GPU and make 6 tracks' });
const back = (page: Page) => page.getByRole('button', { name: 'Back', exact: true });
const rent = (page: Page) => page.getByRole('button', { name: /^Rent now/ });
const highest = (page: Page) => page.getByLabel('Highest price');

test('Return does not rent, and the focus stays inside until Back gives it back', async ({
  page,
}) => {
  const { started } = await review(page);
  await expect(back(page)).toBeFocused();

  await highest(page).focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeVisible();
  await expect(highest(page)).toBeFocused();

  // The page behind it is out of reach.
  for (let tab = 0; tab < 8; tab++) {
    await page.keyboard.press('Tab');
    const inside = await page.evaluate(
      () => document.activeElement === document.body || !!document.activeElement?.closest('dialog'),
    );
    expect(inside).toBe(true);
  }

  await back(page).focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Review and rent' })).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(back(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Review and rent' })).toBeFocused();
  expect(started).toEqual([]);
});

test('what is rented for is what was confirmed, and a refusal says why', async ({ page }) => {
  const { started } = await review(page, {
    start: { status: 409, json: { detail: 'A session is running already.' } },
  });
  await expect(rent(page)).toHaveText('Rent now, about $0.05, limit $0.25');
  await rent(page).focus();
  await page.keyboard.press('Enter');

  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText(
    'The session was not started. A session is running already.',
  );
  await expect(back(page)).toBeFocused();
  const asked = (preset: string, changes: object) => {
    const { name, ...track } = drawnPreset(preset);
    return { preset: name, ...track, ...changes };
  };
  expect(started).toEqual([
    {
      limit: 0.25,
      highest_price: 0.3,
      tracks: [
        asked('Lantern hours', { count: 2 }),
        asked('Glass grid', { count: 3, prompt: EDITED }),
        asked('Study in D', { count: 1 }),
      ],
    },
  ]);
});

test('the highest price decides which GPU it will be, and what it costs', async ({ page }) => {
  await review(page, {
    offers: [
      { gpu: 'Dear GPU', price: 0.5, in_stock: true, beside: 0, kept: 0 },
      { gpu: 'Usual GPU', price: 0.28, in_stock: true, beside: 0, kept: 0 },
      { gpu: 'Cheap GPU', price: 0.19, in_stock: false, beside: 0, kept: 0 },
    ],
  });
  await expect(highest(page)).toHaveValue('0.30');
  await expect(dialog(page)).toContainText('GPUUsual GPUPrice$0.28 an hour');
  await expect(rent(page)).toHaveText(/about \$0.08/);

  await highest(page).fill('0.5');
  await expect(dialog(page)).toContainText('GPUDear GPUPrice$0.50 an hour');
  await expect(rent(page)).toHaveText(/about \$0.13/);

  await highest(page).fill('0.2');
  await expect(dialog(page)).toContainText('GPUCheap GPUPrice$0.19 an hour');

  await highest(page).fill('0.1');
  await expect(dialog(page)).toContainText(
    'No GPU costs $0.10 an hour or less. The cheapest costs $0.19.',
  );
  await expect(rent(page)).toBeDisabled();

  await highest(page).fill('');
  await expect(dialog(page)).toContainText('The highest price is at least $0.05.');
  await expect(rent(page)).toBeDisabled();
});

test('a dearer GPU whose estimate is over the limit is not rented', async ({ page }) => {
  await review(page, {
    offers: [
      { gpu: 'Dear GPU', price: 1.5, in_stock: true, beside: 0, kept: 0 },
      { gpu: 'Usual GPU', price: 0.19, in_stock: true, beside: 0, kept: 0 },
    ],
  });
  await highest(page).fill('2');

  await expect(dialog(page)).toContainText('The estimate, $0.39, is over the limit of $0.25.');
  await expect(rent(page)).toBeDisabled();
});

const TAKEN = { gpu: 'NVIDIA RTX A4500', price: 0.25, in_stock: false, beside: 0, kept: 0 };
const L4 = { gpu: 'NVIDIA L4', price: 0.69, in_stock: true, beside: 0.0045, kept: 833 };
const payMore = (page: Page) => page.getByRole('button', { name: /^Pay up to/ });
/** The statuses of the dialog come to say this, and no more. */
const isSaid = (page: Page, ...words: string[]) =>
  expect(dialog(page).getByRole('status').filter({ hasText: /./ })).toHaveText(words);

test('after Pay up to, Back has the focus, and the new price and limit are said once', async ({
  page,
}) => {
  await review(page, { offers: [TAKEN, L4] });
  await expect(payMore(page)).toHaveText('Pay up to $0.69 an hour, with a limit of $0.40');
  await payMore(page).focus();
  await page.keyboard.press('Enter');

  await expect(back(page)).toBeFocused();
  await expect(payMore(page)).toHaveCount(0);
  await isSaid(page, 'It is the L4 now, at $0.69 an hour. The limit is $0.40.');
  await expect(dialog(page).getByRole('alert')).toHaveCount(0);
  await expect(rent(page)).toHaveText('Rent now, about $0.18, limit $0.40');

  // What was said is not said of another GPU.
  await highest(page).fill('0.25');
  await isSaid(page, 'No GPU up to this price is free now. The L4 is, at $0.69 an hour.');
});

test('when the dearer GPU goes too while Pay up to has the focus, Back gets it', async ({
  page,
}) => {
  await page.clock.install();
  const server = await review(page, { offers: [TAKEN, L4] });
  await payMore(page).focus();
  server.said.offers = [TAKEN, { ...L4, in_stock: false }];
  await page.clock.fastForward('01:01');
  await expect(payMore(page)).toHaveCount(0);
  await expect(back(page)).toBeFocused();
});

test('a price that changes after Pay up to is said once, with what it was then', async ({
  page,
}) => {
  await page.clock.install();
  const server = await review(page, { offers: [TAKEN, L4] });
  server.said.offers = [TAKEN, { ...L4, price: 0.65 }];
  await page.clock.fastForward('01:01');
  await expect(payMore(page)).toHaveText(/^Pay up to \$0.65/);
  await payMore(page).click();
  await expect(dialog(page).getByRole('alert')).toHaveCount(0);
  await isSaid(page, 'It is the L4 now, at $0.65 an hour. The limit is $0.35.');

  server.said.offers = [TAKEN, { ...L4, price: 0.6 }];
  await page.clock.fastForward('01:01');
  await expect(dialog(page).getByRole('alert')).toHaveText(
    'The price has changed: it is $0.60 an hour now. Before, it was the NVIDIA L4 at $0.65 an hour.',
  );
  await isSaid(page);
});

/** Holds the renting back, once it was asked for, until it is let go. */
async function holdRent(page: Page) {
  const { free, letGo } = gate();
  const isRent = (request: Request) => request.method() === 'POST';
  await page.route('/api/session', async (route) => {
    if (isRent(route.request())) await free;
    await route.fallback();
  });
  return { asked: page.waitForRequest(isRent), letGo };
}

for (const [name, button] of [
  ['Rent now', rent],
  ['Back', back],
] as const) {
  test(`while it rents ${name} keeps the focus, a status says so, and nothing is asked twice`, async ({
    page,
  }) => {
    const { said: news, started } = await review(page);
    const { asked, letGo } = await holdRent(page);
    await rent(page).focus();
    await page.keyboard.press('Enter');
    await asked;
    await isSaid(page, 'Renting.');
    await expect(rent(page)).toBeFocused();

    await button(page).focus();
    await expect(button(page)).toBeFocused();
    await expect(button(page)).toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toBeVisible();

    news.start = { status: 200, json: RUNNING };
    news.news = RUNNING;
    letGo();
    await expect(page.getByRole('heading', { name: 'Session' })).toBeFocused();
    expect(started).toHaveLength(1);
  });
}

test('a price that rises while it rents takes the focus from no button', async ({ page }) => {
  await page.clock.install();
  const server = await review(page);
  const { letGo } = await holdRent(page);
  await rent(page).focus();
  await page.keyboard.press('Enter');
  await isSaid(page, 'Renting.');
  server.said.offers = [{ ...L4, price: 0.5 }];
  await page.clock.fastForward('01:01');
  await expect(dialog(page)).toContainText('No GPU costs $0.30 an hour or less.');
  await expect(rent(page)).toBeFocused();
  letGo();
  await expect(back(page)).toBeFocused();
  await expect(rent(page)).toBeDisabled();
});
