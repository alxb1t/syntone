import { expect, type Page } from '@playwright/test';

import { test } from './app';
import { type Key, pressKeys } from './keyboard';
import { answerMake } from './makeServer';
import { bar, BOTH, give, LEFT, noChance, open, press, RIGHT, track } from './music';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const playing = (page: Page) => expect(button(page, 'Pause')).toBeVisible();
const paused = (page: Page) => expect(button(page, 'Play')).toBeVisible();
const like = (page: Page) => button(page, 'Like');

test('each key does its part, on Listen and with the bar', async ({ page }) => {
  await open(page, [LEFT, RIGHT, BOTH]);
  for (const place of ['Listen', 'Library', 'Make']) {
    await page.getByRole('link', { name: place }).click();
    const player = page.getByRole(place === 'Listen' ? 'main' : 'contentinfo');
    const on = player.getByRole('group', { name: 'Pulse' }).getByRole('button', { pressed: true });

    await page.keyboard.press('Space');
    await playing(page);
    await page.keyboard.press('ArrowRight');
    await expect(player).toContainText('right');
    await page.keyboard.press('ArrowLeft');
    await expect(player).toContainText('left');
    await page.keyboard.press('Space');
    await paused(page);
    await page.keyboard.press('l');
    await expect(like(page)).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('l');
    await expect(like(page)).toHaveAttribute('aria-pressed', 'false');
    for (const [i, strength] of ['Off', 'Low', 'Medium', 'High'].entries()) {
      await page.keyboard.press(String(i + 1));
      await expect(on).toHaveText(strength);
    }
  }
});

test('a key with a modifier, and one that is held down, is no press', async ({ page }) => {
  await open(page, [LEFT, RIGHT, BOTH]);
  for (const key of ['Control+l', 'Meta+ArrowRight', 'Alt+ArrowRight', 'Shift+ArrowRight']) {
    await page.keyboard.press(key);
  }
  for (const key of ['Space', 'l', 'ArrowRight']) {
    await page.keyboard.down(key);
    await page.keyboard.down(key); // the repeat of a held key
    await page.keyboard.up(key);
  }
  await playing(page);
  await expect(track(page)).toHaveText('right');
  await page.keyboard.press('ArrowLeft');
  await expect(like(page)).toHaveAttribute('aria-pressed', 'true');
});

test('on a Cyrillic and a French keyboard a key counts by its place, on Dvorak by what it types', async ({
  page,
}) => {
  await open(page, [LEFT, RIGHT]);
  await pressKeys(page, ['д', 'KeyL']);
  await expect(like(page)).toHaveAttribute('aria-pressed', 'true');
  await pressKeys(page, ['Д', 'KeyL']); // with Caps Lock
  await expect(like(page)).toHaveAttribute('aria-pressed', 'false');
  const french: [Key, string][] = [
    [['é', 'Digit2'], 'Low'],
    [['"', 'Digit3'], 'Medium'],
    [["'", 'Digit4'], 'High'],
    [['&', 'Digit1'], 'Off'],
  ];
  for (const [key, strength] of french) {
    await pressKeys(page, key);
    await expect(button(page, strength)).toHaveAttribute('aria-pressed', 'true');
  }
  await pressKeys(page, ['n', 'KeyL'], ['l', 'KeyP']); // only the second is an L
  await expect(like(page)).toHaveAttribute('aria-pressed', 'true');
});

test('a key that the input method takes, and one with AltGr, is no press', async ({ page }) => {
  await open(page, [LEFT, RIGHT]);
  await pressKeys(page, ['Process', 'KeyL'], ['Dead', 'Digit2']);
  await page.evaluate(() => {
    const key = { code: 'KeyL', bubbles: true };
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { ...key, key: 'l', isComposing: true }),
    );
    // With AltGr a Polish L is another letter, and no other modifier is told.
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { ...key, key: 'ł', modifierAltGraph: true }),
    );
  });
  await page.keyboard.press('ArrowRight');
  await expect(track(page)).toHaveText('right');
  await page.keyboard.press('ArrowLeft');
  await expect(track(page)).toHaveText('left');
  await expect(like(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(button(page, 'Off')).toHaveAttribute('aria-pressed', 'true');
});

test('in a text field the keys are letters', async ({ page }) => {
  await open(page, [LEFT, RIGHT]);
  await page.getByRole('main').evaluate((main) => {
    main.append(document.createElement('textarea'), document.createElement('input'));
  });
  for (const field of await page.getByRole('textbox').all()) {
    await field.pressSequentially('l 1');
    await field.press('ArrowRight');
    await pressKeys(page, ['д', 'KeyL'], ['é', 'Digit2']);
    await expect(field).toHaveValue('l 1дé');
  }
  await paused(page);
  await expect(track(page)).toHaveText('left');
  await expect(like(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(button(page, 'Off')).toHaveAttribute('aria-pressed', 'true');
});

test('on the volume the arrows are its own, and the other keys the player’s', async ({ page }) => {
  await open(page, [LEFT, RIGHT]);
  const volume = page.getByRole('slider', { name: 'Volume' });
  await expect(volume).toHaveValue('100');
  await volume.focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  await expect(volume).toHaveValue('99');
  await expect(track(page)).toHaveText('left');

  await page.keyboard.press('2');
  await expect(button(page, 'Low')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('l');
  await expect(like(page)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Space');
  await playing(page);
  await expect(volume).toHaveValue('99');
});

test('Space presses the control that shows the focus, and else plays', async ({ page }) => {
  await open(page, [LEFT, RIGHT]);
  // A click leaves the focus there, without showing it.
  await press(page, 'Like');
  await expect(like(page)).toBeFocused();
  await page.keyboard.press('Space');
  await playing(page);
  await page.keyboard.press('Space');
  await paused(page);
  await expect(like(page)).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(like(page)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(like(page)).toHaveAttribute('aria-pressed', 'false');
  await paused(page);
});

test('without a track the keys do nothing', async ({ page }) => {
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await page.goto('/listen'); // the library is empty
  await expect(button(page, 'Play')).toBeDisabled();
  for (const key of ['Space', 'ArrowRight', 'ArrowLeft', 'l']) await page.keyboard.press(key);
  await expect(button(page, 'Play')).toBeDisabled();
  expect(errors).toEqual([]);
});

/** What the keys change, as the bar has it at the start. */
async function nothingHappened(page: Page) {
  await expect(bar(page)).toContainText('left');
  await expect(button(page, 'Play')).toBeAttached();
  await expect(bar(page).locator('[aria-pressed="true"]')).toHaveText(['Off']);
}

test('on Make the fields keep their keys, and Space ticks a box', async ({ page }) => {
  await noChance(page);
  await give(page, [LEFT, RIGHT]);
  await answerMake(page);
  await page.goto('/make');
  await expect(bar(page)).toBeVisible();
  const box = page.getByRole('checkbox', { name: 'Glass grid' });
  await page.getByRole('checkbox', { name: 'Lantern hours' }).focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(box).toBeFocused();
  await page.keyboard.press('Space');
  await expect(box).toBeChecked();

  const KEYS = ['l', '1', '2', '3', 'Space', 'ArrowRight', 'ArrowLeft'];
  const prompt = page.getByLabel('New prompt', { exact: true });
  const fields = [
    prompt,
    page.getByRole('combobox', { name: 'Category' }),
    page.getByLabel('Tempo, bpm'),
    page.getByLabel('Spend limit', { exact: true }),
  ];
  for (const field of fields) {
    await field.focus();
    for (const key of KEYS) await page.keyboard.press(key);
    await nothingHappened(page);
  }
  await expect(prompt).toHaveValue('l123 ');
});

test('while the confirmation is open the keys do nothing to the player', async ({ page }) => {
  await noChance(page);
  await give(page, [LEFT, RIGHT]);
  await answerMake(page);
  await page.goto('/make');
  await page.getByRole('checkbox', { name: 'Glass grid' }).check();
  await page.getByRole('button', { name: 'Review and rent' }).click();
  await expect(button(page, 'Back')).toBeFocused();
  const dialog = page.getByRole('dialog');
  for (const key of ['l', '2', 'ArrowRight', 'ArrowLeft']) await page.keyboard.press(key);
  // A click in it leaves the focus on no control.
  await dialog.getByRole('heading').click();
  for (const key of ['Space', 'l', '2', 'ArrowRight', 'ArrowLeft']) await page.keyboard.press(key);
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await nothingHappened(page);
  await expect(like(page)).toHaveAttribute('aria-pressed', 'false');

  await page.keyboard.press('ArrowRight');
  await expect(bar(page)).toContainText('right');
});
