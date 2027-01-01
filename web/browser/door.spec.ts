import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, type Page, test as base } from '@playwright/test';

import { serve } from './app';
import { said } from './audition';

type Server = Parameters<Parameters<typeof serve>[1]>[0];

/** A server of its own, and a browser that has not come by its link. */
const test = base.extend<{ folder: string; server: Server }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright reads the names a fixture needs here
  folder: async ({}, use) => {
    const folder = await mkdtemp(join(tmpdir(), 'syntone-'));
    await use(folder);
    await rm(folder, { recursive: true });
  },
  server: async ({ folder }, use) => {
    await serve(folder, use);
  },
});

const small = (page: Page) =>
  page.getByRole('heading', { name: 'This browser does not have the key' });
const preset = (page: Page) => page.getByRole('checkbox', { name: 'Glass grid' });

async function addPreset(page: Page, name: string) {
  await page.getByLabel('New prompt', { exact: true }).fill('rain on a roof');
  await page.getByPlaceholder('Name').fill(name);
  await page.getByRole('button', { name: 'Add to the batch' }).click();
}

test('the link of the terminal opens the app once and for all, and without it a page says where the link is', async ({
  page,
  server,
}) => {
  const { url, link } = server;
  for (const place of ['/', '/library', '/make']) {
    await page.goto(url + place);
    await expect(small(page)).toBeVisible();
    await expect(page.getByRole('main')).toContainText('Open Syntone:');
    await expect(page.getByRole('button')).toHaveCount(0);
  }
  await expect(page).toHaveTitle('Syntone');

  await page.goto(link);
  await expect(page.getByRole('navigation', { name: 'Places' })).toBeVisible();
  const key = new URL(link).searchParams.get('key') ?? '';
  expect(key).toHaveLength(43);
  expect(page.url()).not.toContain(key);
  expect(await page.evaluate(() => document.cookie)).toBe(''); // no script reads it

  await page.goto(`${url}/make`);
  await addPreset(page, 'Rain');
  await expect(page.getByRole('article', { name: 'Rain' })).toBeVisible();

  await server.restart();
  await page.reload();
  await expect(page.getByRole('article', { name: 'Rain' })).toBeVisible();
});

test('an address at localhost leads to the app, too, once the link was opened', async ({
  page,
  server,
}) => {
  const { url, link } = server;
  const elsewhere = `${url.replace('127.0.0.1', 'localhost')}/library?mood=Calm`;
  await page.goto(elsewhere);
  await expect(small(page)).toBeVisible();

  await page.goto(link);
  await page.goto(elsewhere);

  await expect(page.getByRole('navigation', { name: 'Places' })).toBeVisible();
  expect(new URL(page.url()).origin).toBe(url);
  expect(new URL(page.url()).pathname).toBe('/library');
});

test('a page that is open while the key changes says what to do at the next press', async ({
  page,
  folder,
  server,
}) => {
  await page.goto(server.link);
  await page.goto(`${server.url}/make`);
  await expect(preset(page)).toBeVisible();

  // The server that is there again has another key.
  await server.restart(() => rm(join(folder, '.web-key')));
  await addPreset(page, 'Rain');

  await expect(said(page)).toContainText(
    "This browser does not have Syntone's key, or not any more. Open Syntone by the link in the terminal where it was started.",
  );
  await page.reload();
  await expect(small(page)).toBeVisible();
});

test('a page of another site cannot have RunPod asked for prices, and its link leads to the app', async ({
  page,
  server,
}) => {
  const { url, link } = server;
  const { port } = new URL(url);
  const other = createServer((_, answer) => {
    answer.setHeader('Content-Type', 'text/html');
    answer.end(`
      <a href="${url}/make">Syntone</a>
      <script>
        for (const at of ['${url}/api/offers?same-site', 'http://localhost:${port}/api/offers?cross-site'])
          void fetch(at, { mode: 'no-cors', credentials: 'include' });
      </script>`);
  });
  await once(other.listen(0, '127.0.0.1'), 'listening');
  await page.goto(link);
  const answers = new Map<string, number>();
  page.on('response', (answer) => {
    const { pathname, search } = new URL(answer.url());
    if (pathname === '/api/offers') answers.set(search, answer.status());
  });

  await page.goto(`http://127.0.0.1:${String((other.address() as AddressInfo).port)}`);
  await expect
    .poll(() => Object.fromEntries(answers))
    .toEqual({ '?same-site': 403, '?cross-site': 403 });

  await page.getByRole('link', { name: 'Syntone' }).click();
  await expect(preset(page)).toBeVisible();
  await expect.poll(() => answers.get('')).toBe(200); // the app's own
  other.closeAllConnections();
  other.close();
});
