import { expect, type Page } from '@playwright/test';

import { test } from './app';
import { coloursAt } from './frames';
import { settle } from './motion';
import { BOTH, control, give, LEFT, noChance, open, RIGHT, track } from './music';

const TOP = ['Listen', 'Library', 'Make', 'GPU idle nothing rented'];
const PULSE = ['Off', 'Low', 'Medium', 'High'];
const FILTERS = [
  ...['Any category', 'Electronic', 'Classical', 'Cinematic'],
  ...['Any mood', 'Calm', 'Steady', 'Driving'],
  'Favourites',
];
const HEADINGS = ['NAME', 'CATEGORY', 'MOOD', 'TEMPO', 'LENGTH', 'MADE', 'LIKED'];
const ACCENT = [240, 167, 60];

/** Goes on with Tab from the start of the page to its end. Says the name of each control on the way. */
async function walk(page: Page) {
  const names: string[] = [];
  for (;;) {
    await page.keyboard.press('Tab');
    const at = await focused(page);
    if (!at) return names;
    names.push(at.name);
    await seesRing(page, at);
  }
}

type Focused = NonNullable<Awaited<ReturnType<typeof focused>>>;

/** The control that has the focus, and where its outline is. Undefined when none has. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const at = document.activeElement;
    if (!at || at === document.body) return undefined;
    const { x, y, height } = at.getBoundingClientRect();
    const { outlineStyle, outlineWidth, outlineColor, outlineOffset } = getComputedStyle(at);
    return {
      name: at.getAttribute('aria-label') ?? (at as HTMLElement).innerText.replace(/\s+/g, ' '),
      outline: `${outlineWidth} ${outlineStyle} ${outlineColor}`,
      // The middle of its left side. The upper one is out of the window at the links of the top bar.
      spot: { x: Math.round(x - parseFloat(outlineOffset) - 1), y: Math.round(y + height / 2) },
    };
  });

/** Not only that it has one: nothing lies over it, and nothing cuts it off. */
async function seesRing(page: Page, { name, outline, spot }: Focused) {
  expect(outline, name).toBe('2px solid rgb(240, 167, 60)');
  const [colour = []] = await coloursAt(page, [spot]);
  const off = Math.max(...colour.map((value, i) => Math.abs(value - (ACCENT[i] ?? NaN))));
  expect(off, `the ring of ${name}`).toBeLessThan(40);
}

test('Tab leads to every control of Listen, and each shows the focus', async ({ page }) => {
  await open(page, [LEFT, RIGHT]);
  await page.keyboard.press('ArrowRight'); // so that there is a previous one
  await settle(page);
  expect(await walk(page)).toEqual([
    ...TOP,
    'Everything 2 tracks',
    ...PULSE,
    'Like',
    'Not for me',
    'Position in right',
    'Previous',
    'Play',
    'Next',
    'Volume',
  ]);
});

test('the focus stays on Previous when it has led to the first track', async ({ page }) => {
  await open(page, [LEFT, RIGHT]);
  const previous = page.getByRole('button', { name: 'Previous' });
  await page.keyboard.press('ArrowRight');
  await settle(page);
  // By keyboard: one that was clicked shows no focus.
  await page.getByRole('slider', { name: /^Position in/ }).focus();
  await page.keyboard.press('Tab');
  await expect(previous).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(track(page)).toHaveText('left');
  await expect(previous).toBeDisabled();
  await settle(page);
  const at = await focused(page);
  if (!at) throw new Error('the focus is lost');
  await seesRing(page, at);

  await page.keyboard.press('Enter');
  await expect(track(page)).toHaveText('left');
});

for (const place of ['Library', 'Make']) {
  test(`Tab leads to every control of the bar under ${place}`, async ({ page }) => {
    await noChance(page);
    await give(page, [LEFT, RIGHT, { ...BOTH, removed_at: '2026-12-09T12:00:00Z' }]);
    await page.goto(`/${place.toLowerCase()}`);
    await expect(page.getByRole('contentinfo')).toBeVisible();
    await page.keyboard.press('ArrowRight'); // so that there is a previous one
    const bar = [
      'Previous',
      'Play',
      'Next',
      'Position in right',
      'Like',
      'Not for me',
      ...PULSE,
      'Volume',
    ];
    const inRow = ['Play', 'Category of', 'Mood of', 'Like', 'Rename', 'Not for me'];
    const rows = ['left', 'right'].flatMap((name) => inRow.map((what) => `${what} ${name}`));
    const names = await walk(page);
    expect(names.slice(0, TOP.length)).toEqual(TOP);
    expect(names.slice(-bar.length)).toEqual(bar);
    const between = names.slice(TOP.length, -bar.length);
    const table = [...FILTERS, ...HEADINGS, ...rows];
    if (place === 'Library') expect(between).toEqual([...table, 'Not for me 1']);
    else expect(between).not.toEqual([]);
  });
}

test('when nothing matches, and in an empty library, Tab leads to what there is to do', async ({
  page,
}) => {
  await give(page, [LEFT, RIGHT], { mood: 'Steady' });
  await page.goto('/listen');
  await expect(page.getByRole('heading')).toBeVisible();
  await settle(page);
  expect(await walk(page)).toEqual([
    ...TOP,
    'Steady 0 tracks',
    'Calm 2 tracks',
    'Everything 2 tracks',
    'Volume',
  ]);

  await give(page, []);
  await page.goto('/listen');
  await expect(page.getByRole('heading')).toBeVisible();
  await settle(page);
  expect(await walk(page)).toEqual([...TOP, 'Make', 'Volume']);
});

test('the arrows lead to every cell of the picker, and each shows the focus', async ({ page }) => {
  await open(page, [{ ...LEFT, liked: true }, RIGHT], { mood: 'Calm' });
  await control(page).press('Enter');
  const seen: string[] = [];
  for (const key of ['', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowRight']) {
    if (key) await page.keyboard.press(key);
    await settle(page);
    const at = await focused(page);
    if (!at) throw new Error('the focus is lost');
    await seesRing(page, at);
    seen.push(at.name);
  }
  expect(seen).toEqual([
    'Any, Calm, 2 tracks',
    'Favourites, 1 track',
    'Any, any mood, 2 tracks',
    'Electronic, any mood, 2 tracks',
    'Electronic, Calm, 2 tracks',
  ]);
});
