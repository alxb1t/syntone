import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { test as base } from '@playwright/test';

/**
 * `test` with the real app behind it: the built web app on its own server, on a free port and a new
 * music folder. The tests of one worker share it. `page.goto('/make')` is an address of the app.
 */
export const test = base.extend<object, { app: string }>({
  app: [
    // eslint-disable-next-line no-empty-pattern -- Playwright reads the names a fixture needs here
    async ({}, use) => {
      const folder = await mkdtemp(join(tmpdir(), 'syntone-'));
      await serve(folder, use);
      await rm(folder, { recursive: true });
    },
    { scope: 'worker' },
  ],
  baseURL: async ({ app }, use) => {
    await use(app);
  },
});

/** The app on a server of its own, with this music folder, for as long as `use` takes. */
export async function serve(
  folder: string,
  use: (address: string) => Promise<void>,
  settings: Record<string, string> = {},
) {
  const server = spawn('uv', ['run', '--locked', 'syntone', 'start'], {
    cwd: join(import.meta.dirname, '../..'),
    env: { ...process.env, SYNTONE_FOLDER: folder, SYNTONE_PORT: '0', ...settings },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const ended = once(server, 'exit');
  try {
    await use(await address(server));
  } finally {
    server.kill();
    await ended;
  }
}

/** Where the server says it is, once it is there. */
function address(server: ChildProcess): Promise<string> {
  return new Promise((resolve, reject) => {
    let said = '';
    const listen = (chunk: Buffer) => {
      said += chunk.toString();
      const found = /http:\/\/127\.0\.0\.1:\d+/.exec(said);
      if (found) resolve(found[0]);
    };
    server.stdout?.on('data', listen);
    server.stderr?.on('data', listen);
    server.on('error', reject);
    server.on('exit', () => {
      reject(new Error(`the server ended before it was there:\n${said}`));
    });
  });
}
