import { expect, type Page } from '@playwright/test';

import { test } from './app';
import { give, LEFT } from './music';

const PLACES = ['Listen', 'Library', 'Make'];

async function expectPlace(page: Page, place: string) {
  await expect(page).toHaveURL(`/${place.toLowerCase()}`);
  await expect(page.getByRole('main', { name: place })).toBeAttached();
  await expect(page.locator('[aria-current="page"]')).toHaveText([place]);
}

test('the three places are reached by click, and back and forward', async ({ page }) => {
  await page.goto('/');
  await expectPlace(page, 'Listen');

  for (const place of ['Library', 'Make', 'Listen']) {
    await page.getByRole('banner').getByRole('link', { name: place }).click();
    await expectPlace(page, place);
  }

  await page.goBack();
  await expectPlace(page, 'Make');
  await page.goForward();
  await expectPlace(page, 'Listen');
});

for (const place of PLACES) {
  test(`${place} is reached by its address, and a reload stays there`, async ({ page }) => {
    await page.goto(`/${place.toLowerCase()}`);
    await expectPlace(page, place);

    await page.reload();
    await expectPlace(page, place);
  });
}

test('each place has a title of its own, also after Back', async ({ page }) => {
  await page.goto('/listen');
  await expect(page).toHaveTitle('Listen – Syntone');
  for (const place of ['Library', 'Make']) {
    await page.getByRole('banner').getByRole('link', { name: place }).click();
    await expect(page).toHaveTitle(`${place} – Syntone`);
  }
  await page.goBack();
  await expect(page).toHaveTitle('Library – Syntone');

  await page.goto('/make/audition');
  await expect(page).toHaveTitle('Audition – Syntone');
});

/** By keyboard, for only then the focus is also shown where it is led to. */
async function toFirstPreset(page: Page) {
  await page.getByRole('banner').getByRole('link', { name: 'Make' }).press('Enter');
  await page.getByRole('checkbox').first().focus();
}

for (const [place, heading] of [
  ['Listen', 'left'],
  ['Library', 'Library'],
] as const) {
  test(`Back from Make to ${place} leads the focus to a heading there`, async ({ page }) => {
    await give(page, [LEFT]);
    await page.goto(`/${place.toLowerCase()}`);
    await expect(page.getByRole('main').getByText('left', { exact: true })).toBeVisible();
    await toFirstPreset(page);

    await page.goBack();
    await expectPlace(page, place);
    await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeFocused();
    const ringed = page.getByRole(place === 'Library' ? 'main' : 'heading', { name: heading });
    await expect(ringed).toHaveCSS('outline', '2px solid rgb(240, 167, 60)');
  });
}

test('Back to a place that has no heading yet leads the focus to the place', async ({ page }) => {
  await page.route('/api/player', (route) => route.fulfill({ status: 500 }));
  await page.goto('/listen');
  await expect(page.getByText('The library cannot be read.')).toBeVisible();
  await toFirstPreset(page);

  await page.goBack();
  await expect(page.getByRole('main', { name: 'Listen' })).toBeFocused();
});

test('the top bar has the measures and colours of the design', async ({ page }) => {
  await page.goto('/library');

  const bar = page.getByRole('banner');
  await expect(bar).toHaveCSS('height', '56px');
  await expect(bar).toHaveCSS('border-bottom-color', 'rgb(58, 51, 47)');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(20, 17, 15)');

  const current = page.getByRole('link', { name: 'Library' });
  await expect(current).toHaveCSS('color', 'rgb(242, 236, 228)');
  await expect(current).toHaveCSS('font-weight', '600');
  await expect(current).toHaveCSS('border-bottom', '2px solid rgb(240, 167, 60)');

  const other = bar.getByRole('link', { name: 'Make' });
  await expect(other).toHaveCSS('color', 'rgb(201, 191, 180)');
  await expect(other).toHaveCSS('font-weight', '500');
  await other.hover();
  await expect(other).toHaveCSS('color', 'rgb(242, 236, 228)');

  const pill = page.getByRole('link', { name: 'GPU idle nothing rented' });
  await expect(pill).toHaveCSS('border', '1px solid rgb(115, 105, 96)');
  const box = await pill.boundingBox();
  expect([box?.y, box?.height, (box?.x ?? 0) + (box?.width ?? 0)]).toEqual([11, 34, 1360 - 24]);
});

test('the focus is seen by keyboard', async ({ page }) => {
  await page.goto('/listen');
  await expectPlace(page, 'Listen');
  await page.keyboard.press('Tab');

  const first = page.getByRole('link', { name: 'Listen' });
  await expect(first).toBeFocused();
  await expect(first).toHaveCSS('outline', '2px solid rgb(240, 167, 60)');
  await expect(first).toHaveCSS('outline-offset', '2px');
});
