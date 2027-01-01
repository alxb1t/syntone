/** For tests: what the server says about Make, without a server. */

import { vi } from 'vitest';

import type { AuditionNews } from '../audition/api';
import type { AuditionTrack } from '../audition/rule';
import type { Kinds, News, Offers, Practice, Preset, Session, SessionTrack } from '../session/api';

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

/** One that was made has a name, until it is deleted: then that is null. */
export const track = (number: number, changes: Partial<SessionTrack> = {}): SessionTrack => {
  const { name, ...asked } = preset('Glass grid', 'Electronic', 'Steady', 120);
  return {
    number,
    preset: name,
    ...asked,
    state: 'queued',
    track: null,
    name: changes.state === 'made' ? `Track ${String(number)}` : null,
    is_new: false,
    ...changes,
  };
};

/** A session that waits for a GPU, but for the changes. */
export const session = (changes: Partial<Session> = {}): Session => ({
  id: 1,
  limit: 0.25,
  highest_price: 0.3,
  started_at: '2026-12-25T14:02:00Z',
  state: 'waiting',
  tries: 0,
  why_none: null,
  maybe_rented: false,
  gpu: null,
  price: null,
  ending: null,
  why: null,
  released_at: null,
  over: false,
  why_not_over: null,
  seen: false,
  clock: 0,
  cost: 0,
  steps: [{ name: 'waiting', track: null, started: 0, ended: null }],
  tracks: [track(1), track(2)],
  ...changes,
});

const KINDS: Kinds = {
  categories: ['Electronic', 'Classical', 'Cinematic'],
  moods: ['Calm', 'Steady', 'Driving'],
};

const PRACTICE: Practice = {
  scenarios: [
    { name: 'A normal run', says: 'Every track is made.' },
    { name: 'A track fails', says: 'The second track breaks the GPU.' },
  ],
  chosen: 'A normal run',
};

interface Said extends News, Offers {
  presets: Preset[];
  /** What the audition has. */
  audition: AuditionTrack[];
  made: AuditionNews['session'];
  /** It is quit. */
  gone: boolean;
  /** What it answers with an error. */
  broken: string | null;
  /** What is wrong with its library: it does what it was asked, and then can read nothing. Of the GPU it still knows. */
  trouble: string | null;
  /** Why it refuses to save or remove a preset, or to leave a summary. */
  refusal: string | null;
  /** Why it starts no session. */
  notStarted: string | null;
  /** Why it takes no write at all: the browser does not have its key. */
  withoutKey: string | null;
}

/**
 * Answers every `fetch` of the page with what is said here, until `vi.unstubAllGlobals()`. What is said can be changed
 * later on, `asked` has each write, and `sent` what came with the last one of a kind.
 */
export function fakeServer(changes: Partial<Said> = {}) {
  const said: Said = {
    practice: false,
    most: { amount: 5, tracks: 45 },
    release: { unconfirmed: false, asking: false, why: null, should_have_stopped: false },
    session: null,
    new_tracks: 0,
    revision: '',
    offers: [{ gpu: 'RTX A4500', price: 0.19, in_stock: true, beside: 0, kept: 0 }],
    why_none: null,
    presets: PRESETS,
    audition: [],
    made: null,
    gone: false,
    broken: null,
    trouble: null,
    refusal: null,
    notStarted: null,
    withoutKey: null,
    ...changes,
  };
  const asked: string[] = [];
  const sent = new Map<string, unknown>();
  const news = (): News => {
    const { practice, most, release, session, new_tracks, revision } = said;
    return { practice, most, release, session, new_tracks, revision };
  };
  const change = (presets: Preset[]) => (said.presets = presets);
  const answers: Record<string, (body: unknown) => unknown> = {
    'GET /api/session': news,
    'GET /api/offers': () => ({ offers: said.offers, why_none: said.why_none }),
    'GET /api/presets': () => said.presets,
    'POST /api/presets': (body) => change([...said.presets, body as Preset]),
    'DELETE /api/presets?name=Glass%20grid': () =>
      change(said.presets.filter(({ name }) => name !== 'Glass grid')),
    'GET /api/kinds': () => KINDS,
    'GET /api/practice': () => PRACTICE,
    'PUT /api/practice': (body) => ({ ...PRACTICE, ...(body as object) }),
    'POST /api/session': news,
    'POST /api/session/1/stop': news,
    'POST /api/session/1/seen': () => {
      said.session = said.session && { ...said.session, seen: true };
      return news();
    },
    'GET /api/audition': () => ({ tracks: said.audition, session: said.made }),
    'POST /api/release': news,
  };
  vi.stubGlobal('fetch', (address: string, options?: RequestInit) => {
    if (said.gone) return Promise.reject(new TypeError('Failed to fetch'));
    if (said.broken === address) return Promise.resolve(new Response(null, { status: 500 }));
    const question = `${options?.method ?? 'GET'} ${address.replace(/audition\?.*/, 'audition')}`;
    if (options?.method) asked.push(question);
    const answer = answers[question];
    const body: unknown = options?.body ? JSON.parse(options.body as string) : null;
    if (options?.method) sent.set(question, body);
    if (said.withoutKey !== null && options?.method) {
      return Promise.resolve(Response.json({ detail: said.withoutKey }, { status: 403 }));
    }
    if (said.trouble !== null) {
      answer?.(body);
      const { trouble: detail, release } = said;
      return Promise.resolve(Response.json({ detail, release }, { status: 503 }));
    }
    if (said.refusal !== null && /presets|seen/.test(question) && options?.method) {
      return Promise.resolve(Response.json({ detail: said.refusal }, { status: 409 }));
    }
    if (said.notStarted !== null && question === 'POST /api/session') {
      return Promise.resolve(Response.json({ detail: said.notStarted }, { status: 409 }));
    }
    return Promise.resolve(
      answer ? Response.json(answer(body)) : new Response(null, { status: 404 }),
    );
  });
  return { said, asked, sent };
}
