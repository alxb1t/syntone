/** For tests: what the server says about Make, without a server. */

import { vi } from 'vitest';

import type { News, Offers, Practice, Preset, Session, SessionTrack } from '../session/api';

const preset = (name: string, category: string, mood: string, tempo: number): Preset => ({
  name,
  prompt: `the prompt of ${name}`,
  category,
  mood,
  tempo,
  length: 300,
});

export const PRESETS = [
  preset('Glass grid', 'Electronic', 'Steady', 120),
  preset('Lantern hours', 'Cinematic', 'Calm', 100),
];

export const track = (number: number, changes: Partial<SessionTrack> = {}): SessionTrack => {
  const { name, ...asked } = preset('Glass grid', 'Electronic', 'Steady', 120);
  return { number, preset: name, ...asked, state: 'queued', track: null, name: null, ...changes };
};

/** A session that waits for a GPU, but for the changes. */
export const session = (changes: Partial<Session> = {}): Session => ({
  id: 1,
  limit: 0.25,
  highest_price: 0.3,
  started_at: '2026-12-25T14:02:00Z',
  state: 'waiting',
  tries: 0,
  gpu: null,
  price: null,
  ending: null,
  why: null,
  released_at: null,
  over: false,
  clock: 0,
  cost: 0,
  steps: [{ name: 'waiting', track: null, started: 0, ended: null }],
  tracks: [track(1), track(2)],
  ...changes,
});

const PRACTICE: Practice = {
  scenarios: [
    { name: 'A normal run', says: 'Every track is made.' },
    { name: 'A track fails', says: 'The second track breaks the GPU.' },
  ],
  chosen: 'A normal run',
};

interface Said extends News, Offers {
  presets: Preset[];
  /** It is quit. */
  gone: boolean;
}

/**
 * Answers every `fetch` of the page with what is said here, until `vi.unstubAllGlobals()`. What is said can be changed
 * later on, and `asked` has each write.
 */
export function fakeServer(changes: Partial<Said> = {}) {
  const said: Said = {
    practice: false,
    release: { unconfirmed: false, asking: false },
    session: null,
    offers: [{ gpu: 'RTX A4500', price: 0.19, in_stock: true }],
    why_none: null,
    presets: PRESETS,
    gone: false,
    ...changes,
  };
  const asked: string[] = [];
  const news = () => ({ practice: said.practice, release: said.release, session: said.session });
  const answers: Record<string, (body: unknown) => unknown> = {
    'GET /api/session': news,
    'GET /api/offers': () => ({ offers: said.offers, why_none: said.why_none }),
    'GET /api/presets': () => said.presets,
    'GET /api/practice': () => PRACTICE,
    'PUT /api/practice': (body) => ({ ...PRACTICE, ...(body as object) }),
    'POST /api/session/1/stop': news,
    'POST /api/release': news,
  };
  vi.stubGlobal('fetch', (address: string, options?: RequestInit) => {
    if (said.gone) return Promise.reject(new TypeError('Failed to fetch'));
    const question = `${options?.method ?? 'GET'} ${address}`;
    if (options?.method) asked.push(question);
    const answer = answers[question];
    const body: unknown = options?.body ? JSON.parse(options.body as string) : null;
    return Promise.resolve(
      answer ? Response.json(answer(body)) : new Response(null, { status: 404 }),
    );
  });
  return { said, asked };
}
