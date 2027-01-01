import { expect, type Page } from '@playwright/test';

import { test } from './app';
import { answerMake, chooseAsDrawn, drawnPreset, EDITED } from './makeServer';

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
