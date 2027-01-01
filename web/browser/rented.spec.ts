import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';

import { expect, type Page, test as base } from '@playwright/test';

import { comeBy, PROJECT } from './app';
import { bar, blocksOf, record } from './music';

/** What `tests/rented_app.py` says: `Report` there. */
interface Report {
  address: string;
  link: string;
  runpod: string;
  heard: string[];
  rented: { gpu: string; stops_after: number; deleted: boolean }[];
  strangers: number[];
  outside: string[];
}

/** What it is told: `_change` there. */
interface Change {
  cards?: Record<string, { price?: number; in_stock?: boolean }>;
  holds?: 'starting' | 'copying' | '';
}

interface Rented {
  address: string;
  link: string;
  /** Its music folder. */
  music: string;
  /** Has the fake RunPod do this from now on. Gives all that it has heard and rented. */
  tell: (change?: Change) => Promise<Report>;
  /** Quits the app, and gives the last report. */
  quit: () => Promise<Report>;
}

/** The app as it rents a real GPU, but for the address of RunPod: that is the one of the fake. */
const test = base.extend<{ rented: Rented }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright reads the names a fixture needs here
  rented: async ({}, use) => {
    const folder = await mkdtemp(join(tmpdir(), 'syntone-'));
    const script = spawn(
      'uv',
      ['run', '--locked', 'python', join(PROJECT, 'tests/rented_app.py'), folder],
      {
        cwd: PROJECT,
        env: { ...process.env, PYTHONPATH: join(PROJECT, 'image') },
        stdio: ['pipe', 'pipe', 'inherit'],
      },
    );
    const ended = once(script, 'exit');
    const lines = createInterface({ input: script.stdout })[Symbol.asyncIterator]();
    const report = async () => {
      const line = await lines.next();
      if (line.done) throw new Error('the app against the fake RunPod has ended');
      return JSON.parse(line.value) as Report;
    };
    const quit = () => {
      script.stdin.end();
      return report();
    };
    try {
      const { address, link } = await report();
      const tell = (change: Change = {}) => {
        script.stdin.write(`${JSON.stringify(change)}\n`);
        return report();
      };
      await use({ address, link, music: join(folder, 'music'), tell, quit });
    } finally {
      script.stdin.end();
      await ended; // no process and no pod is left then
      await rm(folder, { recursive: true });
    }
  },
  baseURL: async ({ rented }, use) => {
    await use(rented.address);
  },
  context: async ({ context, rented }, use) => {
    await comeBy(context, rented);
    await use(context);
  },
});

const A4500 = 'NVIDIA RTX A4500';
const A5000 = 'NVIDIA RTX A5000';
const ADA = 'NVIDIA RTX 4000 Ada Generation';

const pill = (page: Page, words: RegExp) =>
  page.getByRole('banner').getByRole('link', { name: words });

/** Whether the pill has ever said that this is practice, since the page was loaded. */
async function watchForPractice(page: Page) {
  await page.addInitScript(() => {
    const look = () => {
      if (document.querySelector('header')?.textContent.includes('PRACTICE')) {
        Object.assign(window, { wasPractice: true });
      }
    };
    new MutationObserver(look).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  return () => page.evaluate(() => 'wasPractice' in window);
}

test('from the presets to the last verdict with the code for the real GPU: only the fake RunPod is asked', async ({
  page,
  rented,
}) => {
  test.setTimeout(180_000); // a tenth of it, where nothing else runs
  page.setDefaultTimeout(60_000);
  const soon = expect.configure({ timeout: 60_000 });
  // One that is long enough to start at 0:45, and short ones, which are measured in a moment.
  const database = new DatabaseSync(join(rented.music, 'syntone.db'));
  database.exec("UPDATE presets SET length = iif(name = 'Glass grid', 100, 10)");
  const wasPractice = await watchForPractice(page);
  await record(page);

  // What Make says of the GPU is what RunPod says of it now.
  const batch = page.getByRole('complementary', { name: 'This batch' });
  await rented.tell({ cards: { [A4500]: { price: 0.21 }, [ADA]: { price: 0.29 } } });
  await page.goto('/make');
  await soon(batch).toContainText(`GPU${A4500}Price$0.21 an hour`);
  expect(await wasPractice()).toBe(false);
  await rented.tell({ cards: { [A4500]: { in_stock: false }, [A5000]: { price: 0.23 } } });
  await expect(async () => {
    await page.reload(); // the server keeps the prices for some seconds
    await expect(batch).toContainText(`GPU${A5000}Price$0.23 an hour`);
  }).toPass({ timeout: 60_000 });
  await expect(pill(page, /GPU idle/)).toBeVisible();

  await page.getByRole('checkbox', { name: 'Glass grid' }).check();
  await page.getByRole('checkbox', { name: 'Lantern hours' }).check();
  const lantern = page.getByRole('article', { name: 'Lantern hours' });
  await lantern.getByRole('button', { name: 'One more' }).click();
  await page.getByLabel('Spend limit', { exact: true }).fill('0.40');
  await expect(batch).toContainText('At up to $0.29 an hour the GPU is released after');
  const [, minutes] = /after (\d+) min at the latest/.exec(await batch.innerText()) ?? [];
  await page.getByRole('button', { name: 'Review and rent' }).click();
  const dialog = page.getByRole('dialog', { name: 'Rent a GPU and make 3 tracks' });
  await expect(dialog).toContainText(`GPU${A5000}Price$0.23 an hour`);
  expect((await rented.tell({ holds: 'starting' })).rented).toEqual([]);
  await dialog.getByRole('button', { name: /^Rent now, about \$0\.03, limit \$0\.40$/ }).click();

  // Each step waits until it was seen on the page.
  const steps = page.getByRole('list', { name: 'Session' }).getByRole('listitem');
  await soon(steps.and(page.locator('[aria-current="step"]'))).toContainText('starting');
  await soon(pill(page, /GPU running/)).toBeVisible();
  const running = await rented.tell({ holds: 'copying' });
  const [gpu, ...others] = running.rented;
  expect(others).toEqual([]);
  // The program on it asks for the secret of this rental: so all that follows was asked for with it.
  expect(running.strangers).toEqual([403]);
  expect(gpu).toMatchObject({ gpu: A5000, deleted: false });
  expect(Math.round((gpu?.stops_after ?? 0) / 60)).toBe(Number(minutes)); // the limit, as RunPod gets it
  await soon(steps).toHaveText([
    /^waiting for a GPU/,
    /^starting/,
    /^loading the models/,
    /^making track 1 of 3/,
    /^copying/,
    /^done, GPU released/,
  ]);
  await rented.tell({ holds: '' });

  const audition = page.getByRole('main', { name: 'Audition' });
  const heard = audition.locator('header');
  await soon(heard).toHaveText(
    /^Audition0 of 3 heard3 tracks made in \d+:\d\d for \$0\.\d\d\. GPU released at \d\d:\d\d\.$/,
  );
  await expect(pill(page, /GPU released \$0\.\d\d spent/)).toBeVisible();
  expect((await rented.tell()).rented).toEqual([{ ...gpu, deleted: true }]);
  const files = await readdir(join(rented.music, 'library'), { recursive: true });
  expect(files.filter((name) => name.endsWith('.flac'))).toHaveLength(3);

  const position = page.getByRole('main').getByRole('slider', { name: /^Position in/ });
  await expect(position).toHaveValue('45');
  await page.keyboard.press('Space');
  await expect(bar(page)).toContainText('Audition · Electronic · Steady');
  await soon.poll(async () => Number(await position.inputValue())).toBeGreaterThan(45);
  await soon
    .poll(async () => (await blocksOf(page)).some(({ left, right }) => left + right > 0.1))
    .toBe(true);

  for (const [key, count] of [
    ['l', 1],
    ['x', 2],
    ['z', 1],
    ['x', 2],
  ] as const) {
    await page.keyboard.press(key);
    await expect(heard).toContainText(`${String(count)} of 3 heard`);
  }
  await expect(pill(page, /GPU released/)).toBeVisible();
  await page.keyboard.press('k');
  await expect(heard).toContainText('3 of 3 heard');
  await soon(pill(page, /GPU idle/)).toBeVisible();
  const verdicts = database
    .prepare(
      `SELECT liked, not_for_me_at IS NOT NULL AS away, heard
      FROM verdicts JOIN session_tracks USING (track) ORDER BY number`,
    )
    .all();
  database.close();
  expect(verdicts.map((one) => ({ ...one }))).toEqual([
    { liked: 1, away: 0, heard: 1 },
    { liked: 0, away: 1, heard: 1 },
    { liked: 0, away: 0, heard: 1 },
  ]);
  await page.getByRole('button', { name: 'Make more' }).click();
  await expect(page.getByRole('heading', { name: 'Presets' })).toBeFocused();
  expect(await wasPractice()).toBe(false);

  // Nothing was rented: every call came to the fake, no other machine was tried, and the fake's one GPU is deleted.
  const last = await rented.quit();
  expect(last.runpod).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/v2$/);
  expect(last.outside).toEqual([]);
  expect(last.rented).toEqual([{ ...gpu, deleted: true }]);
  const asked = last.heard.filter((call) => !call.startsWith('GET /v2/'));
  expect(asked).toEqual([
    expect.stringMatching(`^POST /v2/pods .*"${A4500}"`), // the first in turn, and sold out
    expect.stringMatching(`^POST /v2/pods .*"${A5000}"`),
    'DELETE /v2/pods/pod-1 {}',
  ]);
});

test('while no cheap GPU is free, one press rents the dearer one that is, with the limit that the batch needs there', async ({
  page,
  rented,
}) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(60_000);
  const soon = expect.configure({ timeout: 60_000 });
  const database = new DatabaseSync(join(rented.music, 'syntone.db'));
  database.exec('UPDATE presets SET length = 100');
  database.close();
  const gone = { in_stock: false };
  await rented.tell({ cards: { [A4500]: gone, [A5000]: gone, [ADA]: gone } });

  await page.goto('/make');
  await page.getByRole('checkbox', { name: 'Glass grid' }).check();
  const glass = page.getByRole('article', { name: 'Glass grid' });
  await glass.getByRole('button', { name: 'One more' }).click({ clickCount: 2 });
  await page.getByRole('button', { name: 'Review and rent' }).click();
  const dialog = page.getByRole('dialog', { name: 'Rent a GPU and make 3 tracks' });
  await expect(dialog).toContainText('The L4 is, at $0.69 an hour.');
  await dialog.getByRole('button', { name: /^Rent now, about \$0\.04, limit \$0\.25$/ }).click();

  // The cheap ones are tried, and none is rented. Then the L4 is, at one press, and with 5 cents more.
  const waiting = page.getByRole('region', { name: 'Waiting for a free GPU' });
  await soon(waiting).toContainText('RTX A4500, RTX A5000, RTX 4000 Ada');
  expect((await rented.tell({ holds: 'starting' })).rented).toEqual([]);
  await waiting
    .getByRole('button', { name: 'Rent the L4 now: about $0.09, limit $0.30', exact: true })
    .click();

  const steps = page.getByRole('list', { name: 'Session' }).getByRole('listitem');
  await soon(steps.and(page.locator('[aria-current="step"]'))).toContainText('starting');
  await expect(page.getByText('of $0.30', { exact: true })).toBeVisible();
  await expect(page.getByText('so far, at $0.69 an hour')).toBeVisible();
  const [gpu, ...others] = (await rented.tell()).rented;
  expect(others).toEqual([]);
  // What 30 cents pay for at this price, less a slow start and the stop: `stop_time` in money.py.
  expect(gpu).toEqual({ gpu: 'NVIDIA L4', stops_after: 722, deleted: false });

  await page.getByRole('button', { name: 'Stop now' }).click();
  await soon(pill(page, /GPU released/)).toBeVisible();
  const last = await rented.quit();
  expect(last.rented).toEqual([{ ...gpu, deleted: true }]);
  expect(last.outside).toEqual([]);
});
