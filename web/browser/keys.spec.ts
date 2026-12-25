import { expect, type Page } from '@playwright/test';

import { test } from './app';
import { BOTH, LEFT, open, press, RIGHT, track } from './music';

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

test('in a text field the keys are letters', async ({ page }) => {
  await open(page, [LEFT, RIGHT]);
  await page.getByRole('main').evaluate((main) => {
    main.append(document.createElement('textarea'), document.createElement('input'));
  });
  for (const field of await page.getByRole('textbox').all()) {
    await field.pressSequentially('l 1');
    await field.press('ArrowRight');
    await expect(field).toHaveValue('l 1');
  }
  await paused(page);
  await expect(track(page)).toHaveText('left');
  await expect(like(page)).toHaveAttribute('aria-pressed', 'false');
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
