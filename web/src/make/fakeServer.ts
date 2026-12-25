/** For tests: what the server says about Make, without a server. */

import { vi } from 'vitest';

import type { News, Offers, Preset, Session, SessionTrack } from '../session/api';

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

interface Said extends News, Offers {
  presets: Preset[];
}

/** Answers every `fetch` of the page with what is said here, until `vi.unstubAllGlobals()`. */
export function fakeServer(changes: Partial<Said> = {}) {
  const said: Said = {
    practice: false,
    session: null,
    offers: [{ gpu: 'RTX A4500', price: 0.19, in_stock: true }],
    why_none: null,
    presets: PRESETS,
    ...changes,
  };
  const answers: Record<string, () => unknown> = {
    '/api/session': () => ({ practice: said.practice, session: said.session }),
    '/api/offers': () => ({ offers: said.offers, why_none: said.why_none }),
    '/api/presets': () => said.presets,
  };
  vi.stubGlobal('fetch', (address: string) => {
    const answer = answers[address];
    return Promise.resolve(answer ? Response.json(answer()) : new Response(null, { status: 404 }));
  });
}
