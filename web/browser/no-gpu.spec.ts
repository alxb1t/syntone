import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';

import { serve } from './app';

for (const [missing, settings, why] of [
  ['the switch', {}, 'Renting is switched off.'],
  ['the key', { SYNTONE_RENT: '1' }, 'There is no RunPod key.'],
] as const) {
  test(`without ${missing} Make says why nothing can be rented, and offers no way to it`, async ({
    page,
  }) => {
    const folder = await mkdtemp(join(tmpdir(), 'syntone-'));
    await serve(
      folder,
      async ({ url, link }) => {
        await page.goto(link);
        await page.goto(`${url}/make`);
        await page.getByRole('checkbox', { name: 'Glass grid' }).check();

        const batch = page.getByRole('complementary', { name: 'This batch' });
        await expect(batch.getByRole('status').filter({ hasText: why })).toBeVisible();
        await expect(batch.getByRole('button', { name: 'Review and rent' })).toBeDisabled();
      },
      settings,
    );
    await rm(folder, { recursive: true });
  });
}
