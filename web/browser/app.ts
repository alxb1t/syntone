import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { test as base } from '@playwright/test';

const PROJECT = join(import.meta.dirname, '../..');
const run = promisify(execFile);

interface App {
  /**
   * What is in the music folder: nothing yet, or the sample library. `test.use` it for a whole file. `a sample to
   * change` is for a file that takes tracks out of it, which the tests of other files need.
   */
  music: 'empty' | 'sample' | 'a sample to change';
  app: string;
}

/**
 * `test` with the real app behind it: the built web app on its own server, on a free port and a new
 * music folder. The tests of one worker share it, and what they save there. `page.goto('/make')` is an
 * address of the app.
 */
export const test = base.extend<object, App>({
  music: ['empty', { option: true, scope: 'worker' }],
  app: [
    async ({ music }, use) => {
      const folder = await mkdtemp(join(tmpdir(), 'syntone-'));
      if (music !== 'empty') {
        await run('uv', ['run', '--locked', 'syntone', 'sample', folder], { cwd: PROJECT });
      }
      const server = spawn('uv', ['run', '--locked', 'syntone', 'start'], {
        cwd: PROJECT,
        env: { ...process.env, SYNTONE_FOLDER: folder, SYNTONE_PORT: '0' },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      const ended = once(server, 'exit');
      try {
        await use(await address(server));
      } finally {
        server.kill();
        await ended;
        await rm(folder, { recursive: true });
      }
    },
    { scope: 'worker' },
  ],
  baseURL: async ({ app }, use) => {
    await use(app);
  },
});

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
