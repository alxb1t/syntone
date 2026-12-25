import { expect, type Locator, type Page } from '@playwright/test';

import { test } from './app';
import {
  bar,
  blocksOf,
  BOTH,
  CLICK,
  control,
  gate,
  GIVEN_NAME,
  give,
  hears,
  largestStep,
  LEFT,
  longestSilence,
  noChance,
  open,
  press,
  RIGHT,
  track,
} from './music';

/** What the making got wrong is put right in the table of Library: a name, a category, a mood. */

test.use({ music: 'a sample to change' });

test.beforeEach(({ page }) => noChance(page));

const names = (page: Page) => page.getByRole('rowheader');
const field = (page: Page, name: string) => page.getByRole('textbox', { name: `Rename ${name}` });
const rename = (page: Page, name: string) => page.getByRole('button', { name: `Rename ${name}` });
const category = (page: Page, name: string) =>
  page.getByRole('combobox', { name: `Category of ${name}` });
const mood = (page: Page, name: string) => page.getByRole('combobox', { name: `Mood of ${name}` });
/** With the mouse on it, it becomes a select. */
async function reach(menu: Locator) {
  await menu.hover();
  await expect(menu).toHaveJSProperty('tagName', 'SELECT');
}

async function choose(menu: Locator, choice: string) {
  await reach(menu);
  await menu.selectOption(choice);
}
const place = (page: Page, name: string) => page.getByRole('link', { name, exact: true }).click();
const notSaved = (page: Page) => page.getByRole('main').getByRole('alert');

/** Every name that is sent to be saved from here on. */
function sentNames(page: Page) {
  const sent: unknown[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/name')) sent.push(request.postDataJSON());
  });
  return sent;
}

test('a new name, category and mood show at once on every place, and the sound goes on', async ({
  page,
}) => {
  await open(page, [LEFT, RIGHT], { category: 'Electronic' });
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await place(page, 'Library');

  await rename(page, 'left').click();
  await field(page, 'left').fill('Harbor Rain');
  await field(page, 'left').press('Enter');
  await expect(names(page)).toHaveText(['Harbor Rain', 'right']);
  await choose(category(page, 'Harbor Rain'), 'Cinematic');
  await choose(mood(page, 'Harbor Rain'), 'Driving');
  await expect(category(page, 'Harbor Rain')).toHaveValue('Cinematic');
  await expect(bar(page)).toContainText('Harbor Rain');
  await expect(bar(page)).toContainText('Cinematic · Driving');

  await place(page, 'Listen');
  await expect(track(page)).toHaveText('Harbor Rain');
  const main = page.getByRole('main');
  await expect(main.getByText('Cinematic', { exact: true })).toBeVisible();
  await expect(main.getByText('Driving', { exact: true })).toBeVisible();
  await expect(control(page)).toHaveText('Electronic 1 track');
  await control(page).click();
  for (const cell of [
    'Any, any mood, 2 tracks',
    'Electronic, any mood, 1 track',
    'Cinematic, Driving, 1 track',
    'Any, Calm, 1 track',
  ]) {
    await expect(page.getByRole('button', { name: cell })).toBeVisible();
  }
  await page.keyboard.press('Escape');

  // It is no longer in the selection, but it plays on. The next one is.
  await hears(page, 0.5, 0);
  const blocks = await blocksOf(page);
  expect(longestSilence(blocks)).toBeLessThan(0.01);
  expect(largestStep(blocks)).toBeLessThan(CLICK);
  await press(page, 'Next');
  await hears(page, 0, 0.5);
  await press(page, 'Next');
  await expect(track(page)).toHaveText('right');
});

test('Tab leads to the menus, and of quick choices the last one is what is saved', async ({
  page,
}) => {
  await give(page, [LEFT, RIGHT]);
  await page.goto('/library');
  const { free, letGo } = gate();
  const sent: unknown[] = [];
  await page.route(/\/mood$/, async (route) => {
    sent.push(route.request().postDataJSON());
    await free;
    await route.fallback();
  });
  await page.getByRole('button', { name: 'Play left' }).focus();
  await page.keyboard.press('Tab');
  await expect(category(page, 'left')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(mood(page, 'left')).toBeFocused();
  await expect(mood(page, 'left')).toHaveCSS('outline', '2px solid rgb(240, 167, 60)');
  for (const choice of ['Steady', 'Driving', 'Calm']) await mood(page, 'left').selectOption(choice);
  await expect(mood(page, 'left')).toHaveValue('Calm');
  await expect(bar(page)).toContainText('Electronic · Calm');
  expect(sent).toEqual(['Steady']);
  letGo();
  await expect.poll(() => sent).toEqual(['Steady', 'Calm']);

  await page.keyboard.press('Shift+Tab');
  await expect(category(page, 'left')).toBeFocused();
});

test('they are there after a reload, and an empty name brings the given one back', async ({
  page,
}) => {
  await page.goto('/library');
  const given = (await names(page).first().textContent()) ?? '';
  await rename(page, given).click();
  await field(page, given).fill('  Harbor Rain ');
  await field(page, given).press('Enter');
  await choose(category(page, 'Harbor Rain'), 'Classical');
  const saved = page.waitForResponse(/\/mood$/);
  await choose(mood(page, 'Harbor Rain'), 'Driving');
  await saved;
  await page.reload();
  await expect(names(page).first()).toHaveText('Harbor Rain');
  await expect(category(page, 'Harbor Rain')).toHaveText('Classical');
  await expect(mood(page, 'Harbor Rain')).toHaveText('Driving');

  await rename(page, 'Harbor Rain').click();
  await field(page, 'Harbor Rain').fill(' ');
  await field(page, 'Harbor Rain').press('Enter');
  await expect(names(page).first()).toHaveText(given);
});

test('Return and Save save the name, Esc and Cancel leave it, and the focus goes back to Rename', async ({
  page,
}) => {
  await give(page, [LEFT, RIGHT]);
  await page.goto('/library');
  const sent = sentNames(page);
  const edit = async (name: string) => {
    await rename(page, name).click();
    await expect(field(page, name)).toBeFocused();
    await expect(field(page, name)).toHaveValue(name);
    await page.keyboard.type('Other l 1'); // all of it was marked, and no key is the player's here
  };

  await edit('left');
  await page.keyboard.press('Escape');
  await expect(rename(page, 'left')).toBeFocused();
  await edit('left');
  await press(page, 'Cancel');
  await expect(rename(page, 'left')).toBeFocused();
  // One that is as it was needs no saving.
  await rename(page, 'left').click();
  await page.keyboard.press('Enter');
  await expect(rename(page, 'left')).toBeFocused();
  expect(sent).toEqual([]);

  await edit('left');
  await page.keyboard.press('Enter');
  await expect(rename(page, 'Other l 1')).toBeFocused();
  await edit('right');
  await press(page, 'Save');
  await expect(page.getByRole('button', { name: 'Rename Other l 1' })).toHaveCount(2);
  await expect(page.getByRole('row').last().getByText('Rename')).toBeFocused();
  expect(sent).toEqual(['Other l 1', 'Other l 1']);
  await expect(bar(page).getByRole('button', { name: 'Like' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});

test('what is typed stays while the library is read, sorted and changed around it', async ({
  page,
}) => {
  await give(page, [LEFT, RIGHT]);
  await page.goto('/library');
  await rename(page, 'left').click();
  await page.keyboard.type('Harb');

  await give(page, [BOTH, { ...LEFT, name: 'left', liked: true }, RIGHT]);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(names(page)).toHaveCount(3);
  await expect(field(page, 'left')).toBeFocused();
  await page.keyboard.type('or');
  await expect(field(page, 'left')).toHaveValue('Harbor');

  await press(page, 'Name');
  await press(page, 'Name');
  await expect(names(page).first()).toHaveText('right');
  await press(page, 'Like left');
  await choose(category(page, 'left'), 'Cinematic');
  await press(page, 'Play left');
  await expect(field(page, 'left')).toHaveValue('Harbor');
  await field(page, 'left').press('Enter');
  await expect(names(page)).toHaveText(['right', 'Harbor', 'both']);
});

test('the keys that end or leave a composition do not save or leave the name', async ({ page }) => {
  await give(page, [LEFT]);
  await page.goto('/library');
  const sent = sentNames(page);
  await rename(page, 'left').click();
  const keys = await page.context().newCDPSession(page);
  // What Chrome gets while an input method is open: the key is the method's own, 229.
  const toTheMethod = (key: string) =>
    keys.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      key,
      code: key,
      windowsVirtualKeyCode: 229,
    });
  const compose = (text: string) =>
    keys.send('Input.imeSetComposition', {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });

  await compose('あめ');
  await toTheMethod('Enter');
  await keys.send('Input.insertText', { text: '雨' });
  await expect(field(page, 'left')).toHaveValue('雨');
  await compose('おと');
  await toTheMethod('Escape');
  await compose('');
  await expect(field(page, 'left')).toHaveValue('雨');
  expect(sent).toEqual([]);

  await page.keyboard.press('Enter');
  await expect(names(page)).toHaveText(['雨']);
  expect(sent).toEqual(['雨']);
});

test('a name that cannot be saved stays in its field, with a word, until it can', async ({
  page,
}) => {
  await give(page, [LEFT, RIGHT]);
  await page.goto('/library');
  await page.route('/api/tracks/*/name', (route) => route.abort());
  await rename(page, 'left').click();
  await page.keyboard.type('Harbor');
  await page.keyboard.press('Enter');
  await expect(notSaved(page)).toHaveText('Not saved');
  await expect(field(page, 'left')).toHaveValue('Harbor');
  await expect(field(page, 'left')).toBeFocused();
  await expect(bar(page)).toContainText('left');
  await page.keyboard.press('Escape');
  await expect(notSaved(page)).toHaveCount(0);
  await expect(names(page)).toHaveText(['left', 'right']);

  await rename(page, 'left').click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type(' ');
  await page.keyboard.press('Enter');
  await expect(notSaved(page)).toBeVisible();
  await give(page, [LEFT, RIGHT]);
  await page.keyboard.press('Enter');
  await expect(names(page)).toHaveText([GIVEN_NAME, 'right']);
  await expect(notSaved(page)).toHaveCount(0);
});

test('a name on its way is saved once, and not left half-way', async ({ page }) => {
  await give(page, [LEFT]);
  await page.goto('/library');
  const sent = sentNames(page);
  const { free, letGo } = gate();
  await page.route('/api/tracks/*/name', async (route) => {
    await free;
    await route.fallback();
  });
  await rename(page, 'left').click();
  await page.keyboard.type('Harbor');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('x');
  await page.keyboard.press('Escape');
  await expect(field(page, 'left')).toHaveValue('Harbor');
  letGo();
  await expect(names(page)).toHaveText(['Harbor']);
  expect(sent).toEqual(['Harbor']);
});

test('a category that cannot be saved goes back, with a word, also under a filter', async ({
  page,
}) => {
  await give(page, [LEFT, RIGHT]);
  await page.goto('/library');
  await page.route(/\/category$/, (route) => route.abort());
  await press(page, 'Electronic');
  await choose(category(page, 'left'), 'Cinematic'); // so the row leaves the table
  await expect(notSaved(page)).toHaveText('Not saved');
  await expect(names(page)).toHaveText(['leftNot saved', 'right']);
  await reach(category(page, 'left'));
  await expect(category(page, 'left')).toHaveValue('Electronic');

  await choose(mood(page, 'left'), 'Steady');
  await expect(notSaved(page)).toHaveCount(0);
});
