/** What is asked of the server for the player, and what a refusal tells: with the answers of a server, without one. */

import { afterEach, expect, test, vi } from 'vitest';

import { Refused, whyNot } from '../session/api';
import {
  fetchAudio,
  fetchBeats,
  fetchLibrary,
  saveDeleted,
  saveLiked,
  saveName,
  saveNotForMe,
  TrackFault,
} from './library';

afterEach(() => vi.unstubAllGlobals());

const NO_SIGNAL = new AbortController().signal;

/** A server that says this to everything. Gives each request that came, as the browser sends it. */
function server(answer: () => Response | Promise<Response>) {
  const came: Request[] = [];
  vi.stubGlobal('fetch', (address: string, options?: RequestInit) => {
    came.push(new Request(new URL(address, 'http://syntone'), options));
    return Promise.resolve(answer());
  });
  return came;
}

const wrongOf = (asked: Promise<unknown>) =>
  asked.then(
    () => undefined,
    (wrong: unknown) => wrong,
  );

test('a delete that the server refuses throws its reason', async () => {
  const detail = 'Only a track that is not for me can be deleted.';
  const came = server(() => Response.json({ detail }, { status: 409 }));
  const wrong = await wrongOf(saveDeleted('a'));
  expect(wrong).toBeInstanceOf(Refused);
  expect(wrong).toMatchObject({ message: detail, status: 409 });
  expect(came.map(({ method, url }) => `${method} ${url}`)).toEqual([
    'DELETE http://syntone/api/tracks/a',
  ]);
});

test('with trouble in the library a refusal tells of the GPU too', async () => {
  const release = { unconfirmed: true, asking: false, why: null, should_have_stopped: false };
  server(() => Response.json({ detail: 'The disk is full.', release }, { status: 503 }));
  expect(await wrongOf(fetchLibrary())).toMatchObject({ message: 'The disk is full.', release });
});

test('a refusal without a reason tells its status', async () => {
  server(() => new Response('<html>', { status: 502 }));
  const wrong = await wrongOf(saveLiked('a', true));
  expect(wrong).toBeInstanceOf(Refused);
  expect(whyNot(wrong)).toBe('Syntone answered with the error 502.');
});

test('a server that does not answer has refused nothing', async () => {
  const away = new TypeError('Failed to fetch');
  server(() => Promise.reject(away));
  for (const asked of [fetchLibrary(), saveDeleted('a'), fetchAudio('a', NO_SIGNAL)]) {
    const wrong = await wrongOf(asked);
    expect(wrong).toBe(away);
    expect(whyNot(wrong)).toBe('Syntone did not answer.');
  }
});

test.each([
  ['a like that is taken back', () => saveLiked('a', false), 'false'],
  ['an empty name', () => saveName('a', ''), '""'],
  ['a name', () => saveName('a', 'Thin Wire'), '"Thin Wire"'],
])('%s is sent, and arrives when the page is closed', async (_, save, sent) => {
  const came = server(() => Response.json('Glass'));
  await save();
  const [request] = came;
  expect(request?.method).toBe('PUT');
  expect(request?.headers.get('Content-Type')).toBe('application/json');
  expect(request?.keepalive).toBe(true);
  expect(await request?.text()).toBe(sent);
});

test('what has no value is written without one, and arrives when the page is closed', async () => {
  const came = server(() => new Response(null, { status: 204 }));
  await saveNotForMe('a');
  await saveDeleted('a');
  expect(came.map(({ method, keepalive }) => [method, keepalive])).toEqual([
    ['PUT', true],
    ['DELETE', true],
  ]);
  for (const request of came) expect(await request.text()).toBe('');
});

test('a save does not look at what the server says to it', async () => {
  server(() => new Response('', { status: 200 }));
  await expect(saveLiked('a', true)).resolves.toBeUndefined();
});

test('the audio of a track comes as it is, and its beats as numbers', async () => {
  server(() => new Response(new Uint8Array([79, 103, 103])));
  expect([...new Uint8Array(await fetchAudio('a', NO_SIGNAL))]).toEqual([79, 103, 103]);
  server(() => Response.json([0.5, 1]));
  expect(await fetchBeats('a', NO_SIGNAL)).toEqual([0.5, 1]);
});

test('audio that nobody waits for any more is called off', () => {
  const off = new AbortController();
  const came = server(() => new Promise<Response>(() => undefined));
  void fetchAudio('a', off.signal);
  void fetchBeats('a', off.signal);
  expect(came.map(({ signal }) => signal.aborted)).toEqual([false, false]);
  off.abort();
  expect(came.map(({ signal }) => signal.aborted)).toEqual([true, true]);
});

test('only when the audio is not there, the track is at fault', async () => {
  server(() => Response.json({ detail: 'Not Found' }, { status: 404 }));
  expect(await wrongOf(fetchAudio('a', NO_SIGNAL))).toBeInstanceOf(TrackFault);
  server(() => new Response(null, { status: 500 }));
  expect(await wrongOf(fetchAudio('a', NO_SIGNAL))).toBeInstanceOf(Refused);
});
