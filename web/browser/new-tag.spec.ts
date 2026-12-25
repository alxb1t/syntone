import { expect, type Page } from '@playwright/test';

import { test } from './app';
import { cards, judge, panel, toJudge } from './audition';
import { useTestFonts } from './fonts';
import { placeOf } from './frames';
import { goTo, names } from './libraryPage';
import { gate, give, LEFT, noChance, press, RIGHT } from './music';

/** A track that was not judged yet is NEW in Library too, for as long as Make counts it. */

test.use({ music: 'a sample to judge' });

test.beforeEach(({ page }) => noChance(page));

const tag = (page: Page) => page.getByRole('table', { name: 'Tracks' }).getByText('NEW');
const row = (page: Page, name: string) =>
  names(page).filter({ has: page.getByText(name, { exact: true }) });

/** What the summary on Make counts, by the server's own rule. */
const newTracks = (page: Page) => async () => {
  const news = (await (await page.request.get('/api/session')).json()) as { new_tracks: number };
  return news.new_tracks;
};

/** Library with these as the only new tracks. */
async function open(page: Page, count: number) {
  const library = (await (await page.request.get('/api/player')).json()) as {
    tracks: { id: string; name: string }[];
  };
  for (const [i, { id }] of library.tracks.entries()) {
    await judge(page, id, i < count ? 'new' : 'kept');
  }
  await page.goto('/library');
  await expect(tag(page)).toHaveCount(count);
  return library.tracks.slice(0, count).map(({ name }) => name);
}

test('a new track is NEW until it is judged there, whatever else is done with it', async ({
  page,
}) => {
  const [first = '', second = '', third = ''] = await open(page, 3);
  await expect(row(page, first)).toContainText('NEW');

  // Neither a name nor a listen judges it.
  await press(page, `Rename ${first}`);
  await page.keyboard.type('Thin Wire');
  await page.keyboard.press('Enter');
  await press(page, 'Play Thin Wire');
  await expect(row(page, 'Thin Wire')).toContainText('NEW');
  expect(await newTracks(page)()).toBe(3);

  await press(page, 'Like Thin Wire');
  await expect(row(page, 'Thin Wire')).not.toContainText('NEW');
  await expect.poll(newTracks(page)).toBe(2);
  await press(page, 'Like Thin Wire');
  await expect(page.getByRole('button', { name: 'Like Thin Wire' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(tag(page)).toHaveCount(2);

  await press(page, `Not for me ${second}`);
  await press(page, `Remove? ${second}`);
  await expect(tag(page)).toHaveCount(1);
  await page.getByRole('button', { name: /^Not for me \d+$/ }).click();
  await press(page, `Bring back ${second}`);
  await expect(row(page, second)).toBeVisible();
  await expect(tag(page)).toHaveCount(1);

  await page.getByRole('banner').getByRole('link', { name: 'Make' }).click();
  await expect(page.getByRole('button', { name: 'Audition 1 track' })).toBeVisible();
  await goTo(page, 'Library');
  await expect(row(page, third)).toContainText('NEW');
});

test('what the audition says of it, and takes back, is there at once', async ({ page }) => {
  const [name = ''] = await open(page, 1);
  await page.getByRole('banner').getByRole('link', { name: 'Make' }).click();
  await press(page, 'Audition 1 track');
  await expect(cards(page)).toHaveCount(1);
  await page.keyboard.press('k');
  await expect.poll(async () => (await toJudge(page)).length).toBe(0);
  await goTo(page, 'Library');
  await expect(row(page, name)).toBeVisible();
  await expect(tag(page)).toHaveCount(0);

  await page.goBack();
  await panel(page).getByRole('button', { name: /^Undo/ }).click();
  await expect.poll(async () => (await toJudge(page)).length).toBe(1);
  await goTo(page, 'Library');
  await expect(row(page, name)).toContainText('NEW');
});

test('at 1024 a long name gives way to its tag, and to the word that it was not saved', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  const name = 'The long corridor behind the second light';
  await give(page, [{ ...LEFT, name, heard: false }, RIGHT]);
  await page.route('/api/tracks/*/liked', (route) => route.fulfill({ status: 500 }));
  await page.goto('/library');
  await useTestFonts(page);
  await press(page, `Like ${name}`);
  await expect(names(page)).toHaveText([`${name}NEWNot saved`, 'right']);

  const cell = await placeOf('the cell', names(page).first());
  const right = cell.x + cell.width - 12; // its padding
  for (const word of ['NEW', 'Not saved']) {
    const box = await placeOf(word, names(page).getByText(word));
    expect(box.x).toBeGreaterThan(cell.x + 80); // some of the name is still there
    expect(box.x + box.width).toBeLessThanOrEqual(right);
  }
});

test('what the audition has saved of a track is no longer said to be not saved', async ({
  page,
}) => {
  const [name = ''] = await open(page, 1);
  await page.route('/api/tracks/*/liked', (route) => route.fulfill({ status: 500 }));
  await press(page, `Like ${name}`);
  await expect(row(page, name)).toContainText('Not saved');

  await page.getByRole('banner').getByRole('link', { name: 'Make' }).click();
  await press(page, 'Audition 1 track');
  await expect(cards(page)).toHaveCount(1);
  await page.keyboard.press('l');
  await expect.poll(async () => (await toJudge(page)).length).toBe(0);
  await goTo(page, 'Library');
  await expect(page.getByRole('button', { name: `Like ${name}` })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(row(page, name)).toHaveText(name);
});

test('a verdict that is saved late leaves the word on what could not be saved since', async ({
  page,
}) => {
  const [name = ''] = await open(page, 1);
  const { free, letGo } = gate();
  await page.route('/api/tracks/*/verdict', async (route) => {
    await free;
    await route.fallback();
  });
  await page.route('/api/tracks/*/liked', (route) => route.fulfill({ status: 500 }));
  await page.getByRole('banner').getByRole('link', { name: 'Make' }).click();
  await press(page, 'Audition 1 track');
  await expect(cards(page)).toHaveCount(1);
  await page.keyboard.press('k');

  await goTo(page, 'Library');
  await press(page, `Like ${name}`);
  await expect(row(page, name)).toHaveText(`${name}NEWNot saved`);
  letGo();
  await expect(tag(page)).toHaveCount(0);
  await expect(row(page, name)).toHaveText(`${name}Not saved`);
});
