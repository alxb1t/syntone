import { expect, type Page } from '@playwright/test';

import { test } from './app';
import { names, openLists, removed } from './libraryPage';
import { bar, BOTH, give, LEFT, noChance, press, RIGHT, type Tone } from './music';

/** Library without a mouse: every control is reached and used by keyboard, and the focus is never lost. */

test.beforeEach(async ({ page }) => {
  await noChance(page);
  await openLists(page);
});

const field = (page: Page, name: string) => page.getByRole('textbox', { name: `Rename ${name}` });

/** The name of what has the focus. */
const focused = (page: Page) => () =>
  page.evaluate(() => {
    const at = document.activeElement;
    return at === document.body ? 'nothing' : (at?.getAttribute('aria-label') ?? at?.textContent);
  });
const isAt = (page: Page, name: string) => expect.poll(focused(page)).toBe(name);

const keys = async (page: Page, ...pressed: string[]) => {
  for (const key of pressed) await page.keyboard.press(key);
};

/** Goes on with Tab, or back, until this has the focus. */
async function tabTo(page: Page, name: string, key: 'Tab' | 'Shift+Tab' = 'Tab') {
  const passed: (string | null | undefined)[] = [];
  do {
    await page.keyboard.press(key);
    passed.push(await focused(page)());
    if (passed.length > 100) throw new Error(`${name} is not among ${passed.join(', ')}`);
  } while (passed.at(-1) !== name);
}

const tone = (name: string, changes: Partial<Tone> = {}): Tone => ({ ...LEFT, name, ...changes });
const FOUR = ['a', 'b', 'c', 'd'].map((name) => tone(name, { liked: true }));
const REMOVED = ['x', 'y', 'z'].map((name) => tone(name, { removed_at: '2026-12-09T12:00:00Z' }));
const many = (count: number) => Array.from({ length: count }, (_, i) => tone(`t${String(i)}`));

async function openLibrary(page: Page, tones: Tone[]) {
  await give(page, tones);
  await page.goto('/library');
  await expect(bar(page)).toBeVisible();
}

test('all that can be done in Library is done by keyboard', async ({ page }) => {
  await openLibrary(page, [
    { ...LEFT, made_at: '2026-12-18T12:00:00Z' },
    { ...RIGHT, made_at: '2026-12-17T12:00:00Z', category: 'Cinematic' },
    { ...BOTH, made_at: '2026-12-16T12:00:00Z', category: 'Cinematic' },
  ]);
  const inRow = (name: string) => page.getByRole('row').filter({ hasText: name });

  // filter, and sort
  await tabTo(page, 'Cinematic');
  await keys(page, 'Enter');
  await expect(names(page)).toHaveText(['right', 'both']);
  await tabTo(page, 'Name');
  await keys(page, 'Enter');
  await expect(names(page)).toHaveText(['both', 'right']);

  // play, and pause
  await tabTo(page, 'Play right');
  await keys(page, 'Enter');
  await isAt(page, 'Pause right');
  await expect(bar(page)).toContainText('right');
  await keys(page, 'Space');
  await isAt(page, 'Play right');

  // the mood, the category, the like, the name
  await tabTo(page, 'Mood of right');
  await keys(page, 'ArrowDown', 'ArrowDown', 'Enter');
  await expect(inRow('right')).toContainText('Steady');
  await tabTo(page, 'Like right');
  await keys(page, 'Space');
  await expect(page.getByRole('button', { name: 'Like right' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await tabTo(page, 'Rename right');
  await keys(page, 'Enter');
  await page.keyboard.type('Zinc');
  await keys(page, 'Enter');
  await isAt(page, 'Rename Zinc');
  await tabTo(page, 'Category of Zinc', 'Shift+Tab');
  await keys(page, 'Space', 'ArrowUp', 'Enter');
  await expect(names(page)).toHaveText(['both']);
  await tabTo(page, 'Any category', 'Shift+Tab');
  await keys(page, 'Enter');
  await expect(inRow('Zinc')).toContainText('Classical');

  // remove, bring back, remove and delete
  await tabTo(page, 'Not for me both');
  await keys(page, 'Enter', 'Enter');
  await expect(names(page)).toHaveText(['left', 'Zinc']);
  await tabTo(page, 'Not for me1');
  await keys(page, 'Enter');
  await tabTo(page, 'Bring back both');
  await give(page, [LEFT, { ...RIGHT, name: 'Zinc' }, BOTH]);
  await keys(page, 'Enter');
  await expect(names(page)).toHaveText(['both', 'left', 'Zinc']);
  await tabTo(page, 'Not for me both');
  await keys(page, 'Enter', 'Enter');
  await tabTo(page, 'Delete file both');
  await keys(page, 'Enter', 'Enter');
  await expect(removed(page)).toHaveCount(0);
  await expect(names(page)).toHaveText(['left', 'Zinc']);
});

test('Up and Down lead to the same control of the next row, in both tables', async ({ page }) => {
  await openLibrary(page, [...FOUR, ...REMOVED]);
  await press(page, 'Not for me 3');
  for (const [what, end] of [
    ['Play', 'd'],
    ['Like', 'd'],
    ['Rename', 'd'],
    ['Not for me', 'd'],
    ['Delete file', 'z'],
    ['Bring back', 'z'],
  ] as const) {
    const [first, second] = end === 'd' ? ['a', 'b'] : ['x', 'y'];
    await page.getByRole('button', { name: `${what} ${first}` }).focus();
    await keys(page, 'ArrowUp');
    await isAt(page, `${what} ${first}`);
    await keys(page, 'ArrowDown');
    await isAt(page, `${what} ${second}`);
    await keys(page, 'ArrowUp');
    await isAt(page, `${what} ${first}`);
    await keys(page, 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown');
    await isAt(page, `${what} ${end}`);
  }
  await keys(page, 'Shift+ArrowUp');
  await isAt(page, 'Bring back z');

  // Also from the first step of removing, and past it.
  await press(page, 'Not for me b');
  await keys(page, 'ArrowUp');
  await isAt(page, 'Not for me a');
  await keys(page, 'Shift+Tab', 'ArrowDown');
  await isAt(page, 'Remove? b');
  await keys(page, 'ArrowDown');
  await isAt(page, 'Not for me c');
  // Asked by key, the question ends as the focus leaves it.
  await keys(page, 'Enter');
  await isAt(page, 'Remove? c');
  await keys(page, 'ArrowUp', 'ArrowDown');
  await isAt(page, 'Not for me c');
  await expect(names(page)).toHaveCount(4);
});

test('beside a row that gets another name Up and Down lead to Save and Cancel', async ({
  page,
}) => {
  await openLibrary(page, FOUR);
  await press(page, 'Rename b');
  await page.getByRole('button', { name: 'Rename a' }).focus();
  await keys(page, 'ArrowDown');
  await isAt(page, 'Save');
  await keys(page, 'ArrowDown');
  await isAt(page, 'Rename c');
  await keys(page, 'ArrowUp', 'Tab', 'ArrowDown');
  await isAt(page, 'Rename c');
});

test('Up and Down open the list of a menu, and only what is chosen there changes the track', async ({
  page,
}) => {
  await openLibrary(page, FOUR);
  const sent: unknown[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/mood')) sent.push(request.postDataJSON());
  });
  await page.getByRole('button', { name: 'Play b' }).focus();
  await tabTo(page, 'Mood of b');
  const menu = page.getByRole('combobox', { name: 'Mood of b' });
  const isOpen = () => menu.evaluate((menu) => menu.matches(':open'));
  for (const key of ['ArrowDown', 'ArrowUp']) {
    await keys(page, key);
    expect(await isOpen(), key).toBe(true);
    await keys(page, 'Escape');
    expect(await isOpen(), key).toBe(false);
  }
  // Closed, it takes no other key: some systems would choose by these.
  await keys(page, 'End', 'PageDown', 'Home', 'PageUp', 'd', 'Shift+S');
  await isAt(page, 'Mood of b');
  await expect(menu).toHaveValue('Calm');
  expect(sent).toEqual([]);

  await keys(page, 'ArrowDown', 'ArrowDown', 'ArrowDown', 'Enter');
  await expect(menu).toHaveValue('Driving');
  await isAt(page, 'Mood of b');
  expect(sent).toEqual(['Driving']);
});

test('under a filter of its own kind each category can be chosen, and no other track changes', async ({
  page,
}) => {
  await openLibrary(page, FOUR);
  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/category')) sent.push(String(request.postDataJSON()));
  });
  await press(page, 'Electronic');
  await page.getByRole('button', { name: 'Play b' }).focus();
  await keys(page, 'Tab', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'Enter');
  await expect(names(page)).toHaveText(['a', 'c', 'd']);
  await isAt(page, 'Category of c');
  await keys(page, 'ArrowDown', 'Escape');
  await expect(names(page)).toHaveText(['a', 'c', 'd']);
  expect(sent).toEqual(['Cinematic']);
});

test('on a menu that was used the other keys are the player’s', async ({ page }) => {
  await openLibrary(page, [LEFT, RIGHT, BOTH]);
  const menu = page.getByRole('combobox', { name: 'Category of left' });
  await menu.hover();
  await menu.click();
  await keys(page, 'ArrowDown', 'Enter');
  await expect(menu).toHaveValue('Classical');
  await expect(menu).toBeFocused();
  await keys(page, 'ArrowRight');
  await expect(bar(page)).toContainText('right');
  await keys(page, 'ArrowLeft');
  await expect(bar(page)).toContainText('left');
  await keys(page, 'l');
  await expect(bar(page).getByRole('button', { name: 'Like' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await keys(page, 'Space'); // it was not reached by keyboard
  await expect(bar(page).getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(menu).toHaveValue('Classical');
});

test('Space opens the list of a menu that was reached with Tab, also the first time', async ({
  page,
}) => {
  await openLibrary(page, FOUR);
  await page.getByRole('button', { name: 'Play b' }).focus();
  await keys(page, 'Tab', 'Space');
  await isAt(page, 'Category of b');
  const menu = page.getByRole('combobox', { name: 'Category of b' });
  expect(await menu.evaluate((menu) => menu.matches(':open'))).toBe(true);
  await expect(bar(page).getByRole('button', { name: 'Play' })).toBeVisible();
});

test('who comes back to the window finds Space as it was, on a menu too', async ({
  page,
  context,
}) => {
  await openLibrary(page, FOUR);
  // Else each page of a test has the focus all the time.
  const chrome = await context.newCDPSession(page);
  await chrome.send('Emulation.setFocusEmulationEnabled', { enabled: false });
  const other = await context.newPage();
  const leaveAndComeBack = async () => {
    await other.bringToFront();
    await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(false);
    await page.bringToFront();
    await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true);
  };
  await page.bringToFront();
  const menu = page.getByRole('combobox', { name: 'Category of b' });
  const isOpen = () => menu.evaluate((menu) => menu.matches(':open'));

  // Used by mouse: Space is the player's.
  await menu.hover();
  await menu.click();
  await keys(page, 'Escape');
  await expect(menu).toBeFocused();
  await leaveAndComeBack();
  await keys(page, 'Space');
  expect(await isOpen()).toBe(false);
  await expect(bar(page).getByRole('button', { name: 'Pause' })).toBeVisible();

  // Reached by keyboard: Space is the menu's.
  await keys(page, 'Shift+Tab', 'Tab');
  await isAt(page, 'Category of b');
  await leaveAndComeBack();
  await keys(page, 'Space');
  expect(await isOpen()).toBe(true);
  await expect(bar(page).getByRole('button', { name: 'Pause' })).toBeVisible();
});

test('in a field that is typed in Up and Down stay', async ({ page }) => {
  await openLibrary(page, FOUR);
  await press(page, 'Rename b');
  await keys(page, 'ArrowDown', 'ArrowUp');
  await expect(field(page, 'b')).toBeFocused();
});

test('the page scrolls with Up and Down so that all of the row is seen, above the bar', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1360, height: 500 });
  await openLibrary(page, [...many(30), ...REMOVED]);
  await page.getByRole('button', { name: 'Rename t0' }).focus();
  const seen = async (name: string) => {
    await isAt(page, name);
    const button = page.getByRole('button', { name, exact: true });
    const row = page.getByRole('row').filter({ has: button });
    const [box, player] = [await row.boundingBox(), await bar(page).boundingBox()];
    expect(box?.y, name).toBeGreaterThanOrEqual(0);
    expect((box?.y ?? NaN) + (box?.height ?? NaN), name).toBeLessThanOrEqual(player?.y ?? NaN);
  };
  for (let i = 1; i < 30; i++) {
    await keys(page, 'ArrowDown');
    await seen(`Rename t${String(i)}`);
  }
  for (let i = 28; i >= 0; i--) {
    await keys(page, 'ArrowUp');
    await seen(`Rename t${String(i)}`);
  }

  // Also when the order of the table takes it elsewhere.
  await press(page, 'Mood');
  await page.getByRole('button', { name: 'Play t0' }).focus();
  await keys(page, 'Tab', 'Tab', 'ArrowDown', 'ArrowDown', 'Enter');
  await expect(names(page).last()).toHaveText('t0');
  await isAt(page, 'Mood of t0');
  await expect(names(page).last()).toBeInViewport();
});

test('when a row leaves by keyboard the focus is on the same control of the one in its place', async ({
  page,
}) => {
  await openLibrary(page, [...FOUR, ...REMOVED]);
  await press(page, 'Favourites');
  await page.getByRole('button', { name: 'Like b' }).focus();
  await keys(page, 'Enter');
  await isAt(page, 'Like c');
  await expect(page.locator(':focus-visible')).toHaveCount(1);
  await keys(page, 'ArrowDown', 'Space');
  await isAt(page, 'Like c'); // the last one now
  await keys(page, 'Enter');
  await isAt(page, 'Like a');
  await keys(page, 'Enter');
  await expect(names(page)).toHaveCount(0);
  await isAt(page, 'Any category');

  await press(page, 'Favourites');
  await press(page, 'Electronic');
  await page.getByRole('button', { name: 'Play b' }).focus();
  await keys(page, 'Tab', 'ArrowDown', 'ArrowDown', 'Enter');
  await expect(names(page)).toHaveText(['a', 'c', 'd']);
  await isAt(page, 'Category of c');

  await page.getByRole('button', { name: 'Not for me d' }).focus();
  await keys(page, 'Enter', 'Enter');
  await isAt(page, 'Not for me c');
  await expect(names(page)).toHaveText(['a', 'c']);

  await press(page, 'Not for me 4');
  await expect(removed(page)).toHaveText(['d', 'x', 'y', 'z']);
  await page.getByRole('button', { name: 'Delete file x' }).focus();
  await keys(page, 'Enter', 'Enter');
  await isAt(page, 'Delete file y');
  await give(page, [...FOUR, tone('y'), tone('z', { removed_at: '2026-12-09T12:00:00Z' })]);
  await keys(page, 'Tab', 'Enter');
  await isAt(page, 'Bring back z');
});

test('when the last row of all has left, the focus is on what is there to do', async ({ page }) => {
  await openLibrary(page, [tone('a'), tone('x', { removed_at: '2026-12-09T12:00:00Z' })]);
  await press(page, 'Not for me 1');
  await page.getByRole('button', { name: 'Delete file x' }).focus();
  await keys(page, 'Enter', 'Enter');
  await expect(removed(page)).toHaveCount(0);
  await isAt(page, 'Any category');
  await page.getByRole('button', { name: 'Not for me a' }).focus();
  await keys(page, 'Enter', 'Enter');
  await isAt(page, 'Make');
});

test('by mouse nothing gets the focus when a row leaves, and the page stays where it is', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1360, height: 500 });
  await openLibrary(page, [...many(30).map((tone) => ({ ...tone, liked: true })), ...REMOVED]);
  await press(page, 'Favourites');
  await page.evaluate(() => {
    scrollTo(0, 400);
  });
  await press(page, 'Like t12');
  await expect(names(page)).toHaveCount(29);
  await press(page, 'Not for me t13');
  await press(page, 'Remove? t13');
  await expect(names(page)).toHaveCount(28);
  expect(await focused(page)()).toBe('nothing');
  expect(await page.evaluate(() => scrollY)).toBe(400);
});

test('Enter that is held down changes one row, and not each one that takes its place', async ({
  page,
}) => {
  await openLibrary(page, FOUR);
  await press(page, 'Favourites');
  await page.getByRole('button', { name: 'Like a' }).focus();
  for (let i = 0; i < 4; i++) await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await isAt(page, 'Like b');
  await expect(names(page)).toHaveText(['b', 'c', 'd']);

  await press(page, 'Electronic');
  await page.getByRole('button', { name: 'Play b' }).focus();
  await keys(page, 'Tab');
  await keys(page, 'ArrowDown', 'ArrowDown');
  for (let i = 0; i < 4; i++) await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await isAt(page, 'Category of c');
  await expect(names(page)).toHaveText(['c', 'd']);
  const menu = page.getByRole('combobox', { name: 'Category of c' });
  expect(await menu.evaluate((menu) => menu.matches(':open'))).toBe(false);
});

test('a name that is typed stays in its row, also where a filter would take that away', async ({
  page,
}) => {
  await openLibrary(page, [...FOUR, tone('e', { category: 'Classical' })]);
  await press(page, 'Rename b');
  await page.keyboard.type('Harbor');
  await press(page, 'Classical');
  await expect(names(page).last()).toHaveText('e');
  await expect(field(page, 'b')).toHaveValue('Harbor');
  await expect(page.getByRole('main')).toContainText('2 tracks');
  await press(page, 'Any category');
  await press(page, 'Favourites');
  await press(page, 'Like b');
  await expect(field(page, 'b')).toHaveValue('Harbor');

  await field(page, 'b').focus();
  await keys(page, 'Enter');
  await expect(names(page)).toHaveText(['a', 'c', 'd']);
  await isAt(page, 'Rename c');
  await press(page, 'Favourites');
  await expect(names(page)).toHaveText(['a', 'Harbor', 'c', 'd', 'e']);

  await press(page, 'Rename d');
  await press(page, 'Classical');
  await expect(names(page)).toHaveCount(2);
  await field(page, 'd').focus();
  await keys(page, 'Tab', 'Tab', 'Tab', 'Tab', 'Tab');
  await isAt(page, 'Cancel');
  await keys(page, 'Enter');
  await expect(names(page)).toHaveText(['e']);
  await isAt(page, 'Rename e');
});

test('a track that is removed while its name is typed does not come back past the filters', async ({
  page,
}) => {
  await openLibrary(page, [tone('a'), tone('b')]);
  await press(page, 'Rename a');
  await press(page, 'Classical');
  await expect(names(page)).toHaveCount(1);
  await bar(page).getByRole('button', { name: 'Not for me' }).click();
  await bar(page).getByRole('button', { name: 'Remove?' }).click();
  await expect(names(page)).toHaveCount(0);
  await press(page, 'Not for me 1');
  await press(page, 'Bring back a');
  await expect(removed(page)).toHaveCount(0);
  await expect(names(page)).toHaveCount(0);
});
