import { expect } from '@playwright/test';

import { test } from './app';
import { control } from './music';

test.use({ music: 'a sample to change' });

test('the selection, the pulse of a mood, the volume and the clock are there again after a restart', async ({
  page,
  server,
}) => {
  const pulse = page.getByRole('group', { name: 'Pulse' }).getByRole('button', { pressed: true });
  const volume = page.getByRole('slider', { name: 'Volume' });
  await page.goto('/listen');
  await page.evaluate(() => {
    const played = 1 * 3600 + 24 * 60 + 7;
    localStorage.setItem('syntone.sitting', JSON.stringify({ played, last: Date.now() }));
  });
  await volume.fill('62');

  // Twice, so that neither is what the library had before.
  for (const [cell, label, mood, strength] of [
    [/^Any, Steady/, 'Steady', 'Steady', 'Low'],
    [/^Any, Calm/, 'Calm', 'Calm', 'High'],
  ] as const) {
    await control(page).click();
    const saved = Promise.all([
      page.waitForResponse('/api/player/selection'),
      page.waitForResponse(`/api/moods/${mood}/pulse`),
    ]);
    await page.getByRole('dialog').getByRole('button', { name: cell }).click();
    await page.getByRole('button', { name: strength, exact: true }).click();
    await saved;
    await expect(control(page)).toHaveText(new RegExp(`^${label} \\d`));
    const shown = (await control(page).textContent()) ?? '';

    await server.restart();
    await page.reload();
    await expect(control(page)).toHaveText(shown);
    await expect(pulse).toHaveText(strength);
    await expect(volume).toHaveValue('62');
    await expect(page.getByRole('timer')).toHaveText('1:24:07');
    await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled();
  }
});
