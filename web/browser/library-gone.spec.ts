import { mkdtemp, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect } from '@playwright/test';

import { serve, test } from './app';
import { said } from './audition';
import { useTestFonts } from './fonts';
import { answerMake } from './makeServer';
import { RUNNING } from './sessions';
import { isSaidOnce, markEmpty } from './statuses';

test('the music folder is taken away while the app runs: the page says so, and goes on when it is back', async ({
  page,
}) => {
  const place = await mkdtemp(join(tmpdir(), 'syntone-'));
  const folder = join(place, 'music-practice');
  const away = join(place, 'away');
  const main = page.getByRole('main');
  const alert = main.getByRole('alert').filter({ hasText: 'The music folder' });
  const preset = main.getByRole('checkbox', { name: 'Glass grid' });
  const pill = page.getByRole('banner').getByRole('link', { name: 'PRACTICE' });
  const gone = `The music folder ${folder} is not there. Connect its disk, or put the folder back.`;

  // In practice the pill is the widest, and 1024 is the narrowest page.
  await page.setViewportSize({ width: 1024, height: 768 });
  const settings = { SYNTONE_PRACTICE: '1' };
  await serve(
    join(place, 'music'),
    async ({ url, link }) => {
      await page.goto(link);
      await page.goto(`${url}/make`);
      await useTestFonts(page);
      await expect(pill).toContainText('GPU idle');
      await expect(preset).toBeVisible();

      await rename(folder, away);
      await expect(alert).toHaveText(`${gone} This is what it said last.`);
      await expect(pill).toHaveText('PRACTICE GPU unknown the session cannot be read');
      await expect(preset).toBeVisible();
      expect((await page.getByRole('banner').boundingBox())?.height).toBe(57); // one line
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1024);

      await rename(away, folder);
      await expect(alert).toHaveCount(0);
      await expect(pill).toContainText('GPU idle');

      await page.goto(`${url}/make/audition`);
      await expect(main.getByRole('heading', { name: 'No track is new' })).toBeVisible();
      await rename(folder, away);
      await page.reload();
      await expect(alert).toHaveText(gone);

      await rename(away, folder);
      await expect(main.getByRole('heading', { name: 'No track is new' })).toBeVisible();
      await expect(alert).toHaveCount(0);
    },
    settings,
  );
  await rm(place, { recursive: true });
});

for (const width of [1024, 1360]) {
  test(`at ${String(width)} a path of any length has its room, and Stop now stays beside the cost`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 768 });
    await answerMake(page, { news: RUNNING });
    await page.goto('/make');
    await useTestFonts(page);
    const stop = page.getByRole('button', { name: 'Stop now' });
    const at = async () => (await stop.boundingBox())?.x;
    const before = await at();

    const detail = `The music folder /${'afolderwithalongname'.repeat(8)} is not there.`;
    await page.route('/api/session/1/stop', (route) =>
      route.fulfill({ status: 503, json: { detail } }),
    );
    await stop.click();
    await expect(said(page)).toHaveText(detail);
    expect(await at()).toBe(before);

    await page.route('/api/session', (route) => route.fulfill({ status: 503, json: { detail } }));
    await expect(said(page)).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test('a release that is not confirmed is told and asked for again without the library, and after a reload', async ({
  page,
}) => {
  const detail = 'The music folder /music is not there. Connect its disk, or put the folder back.';
  const release = {
    unconfirmed: true,
    asking: false,
    why: 'The GPU is not released: RunPod gave no answer.',
    should_have_stopped: false,
  };
  const broken = { status: 503, json: { detail, release } };
  await page.setViewportSize({ width: 1024, height: 768 });
  await answerMake(page, { news: RUNNING });
  await page.goto('/make');
  await expect(page.getByRole('button', { name: 'Stop now' })).toBeVisible();
  const pill = page.getByRole('banner').getByRole('link', { name: 'Release not confirmed' });
  const notice = page.getByRole('region', { name: 'Release not confirmed' });

  await page.route('/api/session', (route) => route.fulfill(broken));
  await expect(pill).toBeVisible();
  await expect(notice).toContainText(release.why);
  await expect(page.getByText(`${detail} This is what it said last.`)).toBeVisible();

  await page.route('/api/release', (route) => route.fulfill(broken));
  await page.reload();
  await expect(pill).toBeVisible();
  const asked = page.waitForRequest('/api/release');
  await notice.getByRole('button', { name: 'Release again' }).click();
  expect((await asked).method()).toBe('POST');
  await expect(notice.getByRole('alert').filter({ hasText: detail })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1024);
});

test('on a page without the library, the focus stays with the pill, and what is said of the GPU has its status', async ({
  page,
}) => {
  const detail = 'The music folder /music is not there. Connect its disk, or put the folder back.';
  const release = { ...RUNNING.release };
  const main = page.getByRole('main', { name: 'Make' });
  const pill = page.getByRole('banner').getByRole('link', { name: /GPU unknown|Release/ });
  let isGone = true;
  await answerMake(page);
  await page.route('/api/session', (route) =>
    isGone ? route.fulfill({ status: 503, json: { detail, release } }) : route.fallback(),
  );
  await page.goto('/make');
  await expect(main.getByRole('alert')).toHaveText(detail);
  await pill.focus();

  release.unconfirmed = true;
  await expect(pill).toHaveText(/Release not confirmed/);
  await expect(pill).toBeFocused();

  const again = main.getByRole('button', { name: 'Release again' });
  await again.focus();
  await markEmpty(page);
  release.asking = true;
  await isSaidOnce(page, 'Asking the provider.');
  await expect(again).toBeFocused();

  release.unconfirmed = false;
  await isSaidOnce(page, 'GPU unknown');
  await expect(main).toBeFocused();
  // Tab goes on from a click beside all controls, also once the whole page has had the focus.
  isGone = false;
  await main.getByRole('heading', { name: 'New prompt' }).click();
  await page.keyboard.press('Tab');
  await expect(main.getByRole('textbox', { name: 'New prompt' })).toBeFocused();
});

test('a page that is scrolled down stays there when a release is not confirmed, though the pill was clicked', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 400 });
  const { said } = await answerMake(page, { news: RUNNING });
  await page.goto('/library');
  const pill = page.getByRole('banner').getByRole('link', { name: /GPU running|Release/ });
  await pill.click();
  const last = page.getByRole('list', { name: 'Tracks' }).getByRole('listitem').last();
  await last.scrollIntoViewIfNeeded();
  await expect(pill).not.toBeInViewport();

  said.news = { ...RUNNING, release: { ...RUNNING.release, unconfirmed: true } };
  await expect(pill).toHaveText(/Release not confirmed/);
  await expect(pill).toBeFocused();
  await expect(pill).not.toBeInViewport();
});
