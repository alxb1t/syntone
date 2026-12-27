import { expect, type Page } from '@playwright/test';

import { test } from './app';
import { goTo, names, removed } from './libraryPage';
import {
  bar,
  blocksOf,
  BOTH,
  CLICK,
  give,
  hears,
  largestStep,
  LEFT,
  longestSilence,
  noChance,
  open,
  press,
  RIGHT,
} from './music';

/** A track leaves the table of Library for the list under it, and from there comes back or is deleted. */

test.use({ music: 'a sample to change' });

test.beforeEach(({ page }) => noChance(page));

const table = (page: Page) => page.getByRole('table', { name: 'Tracks' });
/** What opens the list, with its count. */
const list = (page: Page, count: number) =>
  page.getByRole('main').getByRole('button', { name: `Not for me ${String(count)}`, exact: true });
const said = (page: Page) => page.getByRole('main').getByRole('alert');

const OLD = { ...BOTH, name: 'old', category: 'Classical', removed_at: '2026-12-09T12:00:00Z' };

/** Both steps, in the row of a track. */
async function remove(page: Page, name: string) {
  await press(page, `Not for me ${name}`);
  await press(page, `Remove? ${name}`);
}

test('a track is removed, brought back with its name and its like, and deleted for good', async ({
  page,
}) => {
  const name = 'Rain on the roof';
  const id = async () => {
    interface Known {
      tracks: { id: string; name: string }[];
    }
    const library = (await (await page.request.get('/api/player')).json()) as Known;
    return library.tracks.find((track) => track.name === name)?.id ?? '';
  };
  await page.goto('/library');
  const track = `/api/tracks/${await id()}`;
  const like = page.getByRole('button', { name: `Like ${name}` });
  await like.click();
  await expect(like).toHaveAttribute('aria-pressed', 'true');

  await remove(page, name);
  await expect(names(page).filter({ hasText: name })).toHaveCount(0);
  await list(page, 2).click();
  await expect(removed(page).first()).toHaveText(name);
  await page.reload();
  await list(page, 2).click();
  await expect(removed(page).first()).toHaveText(name);
  await press(page, `Bring back ${name}`);
  await expect(removed(page)).toHaveCount(1);
  await expect(names(page).filter({ hasText: name })).toHaveCount(1);
  await expect(like).toHaveAttribute('aria-pressed', 'true');

  await remove(page, name);
  await expect(removed(page)).toHaveCount(2);
  expect((await page.request.head(`${track}/audio`)).status()).not.toBe(404);
  await press(page, `Delete file ${name}`);
  await expect(removed(page)).toHaveCount(2);
  await press(page, `Delete file? ${name}`);
  await expect(removed(page)).toHaveCount(1);
  await expect(list(page, 1)).toBeVisible();
  expect((await page.request.get(`${track}/audio`)).status()).toBe(404);
  await page.reload();
  await expect(list(page, 1)).toBeVisible();
  await expect(names(page).filter({ hasText: name })).toHaveCount(0);
});

test('the row of the current track gives way to the next track, with a fade', async ({ page }) => {
  await open(page, [LEFT, RIGHT]);
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await goTo(page, 'Library');
  await remove(page, 'left');
  await hears(page, 0, 0.5);
  await expect(bar(page)).toContainText('right');
  await expect(names(page)).toHaveText(['right']);
  const blocks = await blocksOf(page);
  expect(longestSilence(blocks)).toBeLessThan(0.01);
  expect(largestStep(blocks)).toBeLessThan(CLICK);
});

test('one that does not play leaves the sound alone, and so does its deletion', async ({
  page,
}) => {
  await open(page, [LEFT, RIGHT, BOTH]);
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await goTo(page, 'Library');
  await remove(page, 'right');
  await list(page, 1).click();
  await press(page, 'Delete file right');
  await press(page, 'Delete file? right');
  await expect(removed(page)).toHaveCount(0);
  const since = (await blocksOf(page)).length;
  await expect.poll(async () => (await blocksOf(page)).length).toBeGreaterThan(since + 100);
  const from = (await blocksOf(page)).findIndex(({ left }) => left > 0.499);
  const levels = (await blocksOf(page)).slice(from).map(({ leftLow }) => leftLow);
  expect(Math.min(...levels)).toBeGreaterThan(0.49);
  await press(page, 'Next');
  await hears(page, 0.3, 0.3);
});

test('what the bar and Listen remove is in the list at once, the last one first', async ({
  page,
}) => {
  await open(page, [LEFT, RIGHT, BOTH, OLD]);
  await press(page, 'Not for me');
  await press(page, 'Remove?');
  await goTo(page, 'Library');
  await list(page, 2).click();
  await expect(removed(page)).toHaveText(['left', 'old']);
  await bar(page).getByRole('button', { name: 'Not for me' }).click();
  await bar(page).getByRole('button', { name: 'Remove?' }).click();
  await expect(removed(page)).toHaveText(['right', 'left', 'old']);
  await expect(names(page)).toHaveText(['both']);
});

test('the list is closed at first, says when each was removed, and is not there while empty', async ({
  page,
}) => {
  await give(page, [LEFT, OLD]);
  await page.goto('/library');
  await expect(list(page, 1)).toHaveAttribute('aria-expanded', 'false');
  await expect(removed(page)).toHaveCount(0);
  await list(page, 1).click();
  await expect(list(page, 1)).toHaveAttribute('aria-expanded', 'true');
  const cells = page.getByRole('table', { name: 'Not for me' }).getByRole('cell');
  await expect(cells).toHaveText(['Classical', 'Calm', /^removed 9 Dec/, 'Delete fileBring back']);
  await press(page, 'Bring back old');
  await expect(names(page)).toHaveText(['left', 'old']);
  await give(page, [LEFT]);
  await page.reload();
  await expect(names(page)).toHaveCount(1);
  await expect(page.getByRole('main').getByText('Not for me')).toHaveCount(0);
});

test('at the first step the question stands where the buttons were, and Esc takes it back', async ({
  page,
}) => {
  await give(page, [LEFT, OLD]);
  await page.goto('/library');
  const cell = table(page).getByRole('cell').last();
  const inside = async (name: string) => {
    const [button, around] = [page.getByRole('button', { name }), cell];
    const [box, room] = [await button.boundingBox(), await around.boundingBox()];
    return !!box && !!room && box.x >= room.x && box.x + box.width <= room.x + room.width;
  };
  await press(page, 'Not for me left');
  expect(await inside('Remove? left')).toBe(true);
  await expect(page.getByRole('button', { name: 'Rename left' })).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Rename left' })).toBeVisible();

  await list(page, 1).click();
  await press(page, 'Delete file old');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Delete file old' })).toBeVisible();
  await expect(names(page)).toHaveText(['left']);
  await expect(removed(page)).toHaveText(['old']);
});

test('a double click removes nothing, and deletes nothing', async ({ page }) => {
  await give(page, [LEFT, OLD]);
  await page.goto('/library');
  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET') sent.push(request.url());
  });
  await list(page, 1).click();
  await page.getByRole('button', { name: 'Delete file old' }).dblclick();
  await expect(page.getByRole('button', { name: 'Delete file? old' })).toBeVisible();
  await page.getByRole('button', { name: 'Not for me left' }).dblclick();
  await expect(page.getByRole('button', { name: 'Remove? left' })).toBeVisible();
  expect(sent).toEqual([]);
});

test('one that is brought back stays in the list while the library cannot be read', async ({
  page,
}) => {
  await give(page, [LEFT, OLD]);
  await page.goto('/library');
  await list(page, 1).click();
  await page.route('/api/player', (route) => route.abort());
  await press(page, 'Bring back old');
  await expect(removed(page)).toHaveText(['oldNot brought back']);
  await expect(names(page)).toHaveText(['left']);
  await give(page, [LEFT, { ...BOTH, name: 'old' }]);
  await press(page, 'Bring back old');
  await expect(names(page)).toHaveText(['left', 'old']);
  await expect(removed(page)).toHaveCount(0);
});

test('what cannot be removed, brought back or deleted stays, with a word', async ({ page }) => {
  await give(page, [LEFT, OLD]);
  await page.goto('/library');
  await page.route(/\/api\/tracks\//, (route) =>
    ['PUT', 'DELETE'].includes(route.request().method())
      ? route.fulfill({ status: 500 })
      : route.fallback(),
  );
  await remove(page, 'left');
  await expect(said(page)).toHaveText('Not saved');
  await expect(names(page)).toHaveText(['leftNot saved']);

  await list(page, 1).click();
  await press(page, 'Bring back old');
  await expect(removed(page)).toHaveText(['oldNot brought back']);
  await press(page, 'Delete file old');
  await press(page, 'Delete file? old');
  await expect(removed(page)).toHaveText(['oldNot deleted']);

  await give(page, [LEFT, OLD]);
  await press(page, 'Delete file old');
  await press(page, 'Delete file? old');
  await remove(page, 'left');
  await expect(names(page)).toHaveCount(0);
  await expect(removed(page)).toHaveText(['left']);
  await expect(said(page)).toHaveCount(0);
});
