import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { type APIRequestContext, expect, test as base } from '@playwright/test';

export const PROJECT = join(import.meta.dirname, '../..');
const run = promisify(execFile);

const make = (folder: string, ...maker: string[]) =>
  run('uv', ['run', '--locked', ...maker, folder], { cwd: PROJECT });

/** The sample library, in this music folder. */
export const makeSample = (folder: string) => make(folder, 'syntone', 'sample');

/** So many tracks, without audio. */
const makeMany = (folder: string, tracks: number) =>
  make(folder, 'python', 'tests/many_tracks.py', String(tracks));

interface App {
  /**
   * What is in the music folder: nothing yet, or the sample library. `test.use` it for a whole file. `a sample to
   * change` is for a file that takes tracks out of it, or saves a selection, which the tests of other files need; `a
   * sample to judge` for one that changes what every track is. `500 tracks` and `5000 tracks`
   * have no audio.
   */
  music:
    'empty' | 'sample' | 'a sample to change' | 'a sample to judge' | '500 tracks' | '5000 tracks';
  server: Server;
}

interface Server {
  url: string;
  /** To the same place, as the terminal says it: with the key that a browser needs to see the app and to write. */
  link: string;
  /** Stops it and starts it again, on the same music folder and at the same address. `between` is while it is away. */
  restart: (between?: () => Promise<void>) => Promise<void>;
}

/**
 * `test` with the real app behind it: the built web app on its own server, on a free port and a new
 * music folder. The tests of one worker share it, and what they save there. `page.goto('/make')` is an
 * address of the app.
 *
 * The browser has come by the link of that server, so `page`, `context` and `request` may write. One that goes to another
 * server, which a test has started with `serve`, goes to its `link` first.
 */
export const test = base.extend<object, App>({
  music: ['empty', { option: true, scope: 'worker' }],
  server: [
    async ({ music }, use) => {
      const folder = await mkdtemp(join(tmpdir(), 'syntone-'));
      if (music === '500 tracks') await makeMany(folder, 500);
      else if (music === '5000 tracks') await makeMany(folder, 5000);
      else if (music !== 'empty') await makeSample(folder);
      await serve(folder, use);
      await rm(folder, { recursive: true });
    },
    { scope: 'worker' },
  ],
  baseURL: async ({ server }, use) => {
    await use(server.url);
  },
  // A page asks the server by itself, every two seconds. Such a question may be on its way through a test's own
  // answer (`alter` in music.ts) when the test is over and the page closes: that is no fault of the test.
  context: async ({ context, server }, use) => {
    await comeBy(context, server);
    await use(context);
    await Promise.all(context.pages().map((page) => page.unrouteAll({ behavior: 'ignoreErrors' })));
  },
  request: async ({ request, server }, use) => {
    await comeBy({ request }, server);
    await use(request);
  },
});

/** Has the browser keep the key, for all its pages and its own requests. */
export async function comeBy(
  { request }: { request: APIRequestContext },
  { link }: Pick<Server, 'link'>,
) {
  await expect(await request.get(link)).toBeOK();
}

/** The app on a server of its own, with this music folder, for as long as `use` takes. */
export async function serve(
  folder: string,
  use: (server: Server) => Promise<void>,
  settings: Record<string, string> = {},
) {
  const start = async (port: string) => {
    const process = spawnServer({ SYNTONE_FOLDER: folder, SYNTONE_PORT: port, ...settings });
    const ended = once(process, 'exit');
    const stop = async () => {
      process.kill();
      await ended;
    };
    try {
      return { link: await linkOf(process), stop };
    } catch (error) {
      await stop();
      throw error;
    }
  };
  let running = await start('0');
  const { link } = running;
  const url = new URL(link).origin;
  const restart: Server['restart'] = async (between) => {
    await running.stop();
    try {
      await between?.();
    } finally {
      running = await start(new URL(url).port);
    }
  };
  try {
    await use({ url, link, restart });
  } finally {
    await running.stop();
  }
}

/**
 * Nothing can be rented, whatever is set where the tests are run. A test may set one of the two again, never both. Only
 * `tests/rented_app.py` starts an app that has both: with the address of the fake RunPod in the place of the real one's,
 * the fake's own key, and no way to another machine.
 */
const RENTS_NOTHING = { SYNTONE_RENT: '0', RUNPOD_API_KEY: '' };

const spawnServer = (settings: Record<string, string>) =>
  spawn('uv', ['run', '--locked', 'syntone', 'start'], {
    cwd: PROJECT,
    env: { ...process.env, ...RENTS_NOTHING, ...settings },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

/** The link that the server says, once it is there. */
function linkOf(server: ChildProcess): Promise<string> {
  return new Promise((resolve, reject) => {
    let said = '';
    const listen = (chunk: Buffer) => {
      said += chunk.toString();
      const [, link] = /Open Syntone: (\S+)\n/.exec(said) ?? [];
      if (link) resolve(link);
    };
    server.stdout?.on('data', listen);
    server.stderr?.on('data', listen);
    server.on('error', reject);
    server.on('exit', () => {
      reject(new Error(`the server ended before it was there:\n${said}`));
    });
  });
}
