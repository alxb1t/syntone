import { expect, type Page, type Route } from '@playwright/test';

import { test } from './app';
import { useTestFonts } from './fonts';
import { names } from './libraryPage';
import { BOTH, give, LEFT, noChance, press, RIGHT } from './music';

/** What Library shows when it is not as frame 08 has it. */

test.beforeEach(({ page }) => noChance(page));

const main = (page: Page) => page.getByRole('main');
const REMOVED = { ...BOTH, name: 'old', removed_at: '2026-12-09T12:00:00Z' };

test('while the server does not answer Library says so, and a moment later it is there', async ({
  page,
}) => {
  let isAway = true;
  await give(page, [LEFT]);
  await page.route('/api/player', (route) =>
    isAway ? route.fulfill({ status: 500 }) : route.fallback(),
  );
  await page.goto('/library');
  await expect(page.getByRole('status').getByText('The library cannot be read.')).toBeVisible();
  isAway = false;
  await expect(names(page)).toHaveText(['left']);
  await expect(page.getByText('cannot be read')).toHaveCount(0);
});

for (const place of ['library', 'listen']) {
  test(`a library that is broken from the start is told on ${place} in the server’s own sentence`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await give(page, [LEFT]);
    const detail = `The music folder /${'afolderwithalongname'.repeat(8)} is not there.`;
    const isGone = (route: Route) => route.fulfill({ status: 503, json: { detail } });
    for (const address of ['/api/session', '/api/player']) await page.route(address, isGone);
    await page.goto(`/${place}`);
    await useTestFonts(page);
    const away = main(page).getByRole('status');
    await expect(away).toHaveText(`${detail} Trying again.`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1024);

    for (const address of ['/api/session', '/api/player']) await page.unroute(address, isGone);
    await expect(away).toHaveCount(0);
    await expect(main(page).getByText('left').first()).toBeVisible();
  });
}

test('when the server goes away later the tracks stay, and what is not saved says so', async ({
  page,
}) => {
  await give(page, [LEFT, RIGHT]);
  await page.goto('/library');
  await expect(names(page)).toHaveCount(2);
  await page.route('/api/**', (route) => route.abort());
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await press(page, 'Like left');
  await expect(names(page)).toHaveText(['leftNot saved', 'right']);
  await expect(page.getByRole('button', { name: 'Like left' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});

test('an empty library leads to Make, and still brings a track back', async ({ page }) => {
  await give(page, [REMOVED]);
  await page.goto('/library');
  await expect(main(page).getByRole('heading', { name: 'No tracks yet' })).toBeVisible();
  await expect(main(page).getByRole('table')).toHaveCount(0);
  await expect(main(page).getByRole('button')).toHaveText(['Not for me1']);
  await press(page, 'Not for me 1');
  await expect(page.getByRole('button', { name: 'Bring back old' })).toBeVisible();

  await main(page).getByRole('link', { name: 'Make' }).click();
  await expect(page.getByRole('main', { name: 'Make' })).toBeAttached();
});

test('when no track matches the filters a word says so, and the filters are still there', async ({
  page,
}) => {
  await give(page, [LEFT, RIGHT]);
  await page.goto('/library');
  await expect(main(page).getByText('Nothing matches')).toHaveCount(0);
  await press(page, 'Classical');
  await expect(names(page)).toHaveCount(0);
  await expect(main(page).getByText('Nothing matches')).toBeVisible();
  await press(page, 'Any category');
  await expect(names(page)).toHaveCount(2);
  await expect(main(page).getByText('Nothing matches')).toHaveCount(0);
});

test('at 1024 every part of a row has its room, also with a long name and the year', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  const name = 'The long corridor behind the second light';
  await give(page, [
    { ...LEFT, name, category: 'Electronic', mood: 'Driving', made_at: '2024-12-28T12:00:00Z' },
    { ...RIGHT, made_at: '2024-12-28T12:00:00Z' },
    { ...REMOVED, name: `${name} of the old harbor`, removed_at: '2024-12-28T12:00:00Z' },
  ]);
  await page.goto('/library');
  await useTestFonts(page);
  await press(page, 'Not for me 1');
  /** The texts that run out of their cell, and the controls that lie over the one after them. */
  const tight = () =>
    page.getByRole('main').evaluate((main) => {
      const texts = [...main.querySelectorAll('tbody td:not(:has(button, input))')];
      const controls = [...main.querySelectorAll('tbody :is(button, input)')]
        .filter((control) => control.checkVisibility())
        .map((control) => ({ control, box: control.getBoundingClientRect() }));
      const isUnder = (a: DOMRect, b?: DOMRect) =>
        !!b && a.right > b.x && b.right > a.x && a.bottom > b.y && b.bottom > a.y;
      return [
        ...texts.filter((text) => text.scrollWidth > text.clientWidth),
        ...controls
          .filter(({ box }, i) => isUnder(box, controls[i + 1]?.box))
          .map(({ control }) => control),
      ].map((part) => part.outerHTML);
    });
  expect(await tight()).toEqual([]);
  await press(page, `Not for me ${name}`);
  expect(await tight()).toEqual([]);
  await press(page, 'Rename right');
  await press(page, `Delete file ${name} of the old harbor`);
  expect(await tight()).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1024);
});
