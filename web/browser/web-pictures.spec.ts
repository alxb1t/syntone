import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, type Page } from '@playwright/test';

import { clockFace } from '../src/player/sitting';
import { makeSample, PROJECT, serve, test as base } from './app';
import { judge, toJudge } from './audition';
import { useTestFonts } from './fonts';
import { settle } from './motion';
import { bar, noChance, playOffline, track } from './music';

/** The pictures of the web app in the README. `make web-pictures` writes them anew. */
const FOLDER = join(PROJECT, 'docs/pictures');

/** The app on a pretend GPU, with the sample library in its music folder: nobody's own tracks. */
const test = base.extend({
  server: [
    // eslint-disable-next-line no-empty-pattern -- Playwright reads the names a fixture needs here
    async ({}, use) => {
      const folder = await mkdtemp(join(tmpdir(), 'syntone-'));
      await makeSample(join(folder, 'music-practice'));
      await serve(join(folder, 'music'), use, { SYNTONE_PRACTICE: '1' });
      await rm(folder, { recursive: true });
    },
    { scope: 'worker' },
  ],
});

/** So many seconds have sounded in this sitting, before the pictures are taken. */
const SITTING = 42 * 60 + 17;

// GitHub shows a page 830 wide, so a window as narrow as the design allows keeps its text readable there.
test.use({ viewport: { width: 1024, height: 700 }, deviceScaleFactor: 2 });

/**
 * Takes the picture, and keeps it only when told to: it is a little different on each machine. They are in git, so a
 * drawn background is a `.jpg`, a quarter as large and the same to the eye.
 */
async function take(page: Page, name: string) {
  await page.mouse.move(0, 0);
  await settle(page);
  const picture = await page.screenshot(name.endsWith('.jpg') ? { type: 'jpeg', quality: 92 } : {});
  const file = join(FOLDER, name);
  if (process.env.WEB_PICTURES === 'write') {
    await mkdir(FOLDER, { recursive: true });
    await writeFile(file, picture);
  }
  await access(file); // the README shows it
}

test('the pictures of the README: Listen while a track plays, and Make with its price', async ({
  page,
}) => {
  test.slow();
  // No sound, and no time goes by in it: the track stays where it is put, however slow the machine is.
  await playOffline(page, { sampleRate: 8000, seconds: 1 });
  await noChance(page);
  await page.addInitScript((played) => {
    localStorage.setItem('syntone.sitting', JSON.stringify({ played, last: Date.now() }));
  }, SITTING);
  for (const { id } of await toJudge(page)) await judge(page, id, 'kept'); // or Make begins with them

  await page.goto('/library');
  await useTestFonts(page);
  const row = page.getByRole('row', { name: 'Faded Rainfall' });
  await row.getByRole('button', { name: /^Play/ }).click();
  const places = page.getByRole('navigation');
  await places.getByRole('link', { name: 'Listen' }).click();
  await expect(track(page)).toHaveText('Faded Rainfall');
  await page.getByRole('slider', { name: 'Position in Faded Rainfall' }).fill('6');
  await expect(page.getByText('0:06', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'High', pressed: true })).toBeVisible();
  await expect(page.getByRole('timer', { name: 'Session clock' })).toHaveText(clockFace(SITTING));
  await take(page, 'web-listen.jpg');

  await places.getByRole('link', { name: 'Make' }).click();
  await page.getByRole('checkbox', { name: 'Glass grid' }).check();
  const glass = page.getByRole('article', { name: 'Glass grid' });
  await glass.getByRole('button', { name: 'One more' }).click();
  await page.getByRole('checkbox', { name: 'Quiet study' }).check();
  const batch = page.getByRole('complementary', { name: 'This batch' });
  await expect(batch).toContainText(/\$0\.\d\dabout, for 3 tracks/);
  await expect(batch).toContainText('Pretend GPU');
  await expect(batch.getByRole('button', { name: 'Review and rent' })).toBeEnabled();
  await expect(page.getByRole('banner')).toContainText('PRACTICE');
  await expect(bar(page)).toContainText('Faded Rainfall');
  await expect(page.getByRole('region', { name: /new$/ })).toHaveCount(0);
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  await take(page, 'web-make.png');
});
