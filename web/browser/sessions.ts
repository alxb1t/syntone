import type { News, Session, SessionTrack } from '../src/session/api';
import { drawnPreset, NEWS } from './makeServer';

/** The sample data of frames 11 to 13: a batch of six, as frame 09 chooses it. */

const today = (hour: number, minute: number) => new Date(2026, 11, 25, hour, minute).toISOString();

const track = (number: number, preset: string): SessionTrack => {
  const { name, ...asked } = drawnPreset(preset);
  return {
    number,
    preset: name,
    ...asked,
    state: 'queued',
    track: null,
    name: null,
    is_new: false,
  };
};
const TRACKS = [
  track(1, 'Lantern hours'),
  track(2, 'Lantern hours'),
  track(3, 'Glass grid'),
  track(4, 'Glass grid'),
  track(5, 'Glass grid'),
  track(6, 'Study in D'),
];
const made = (name: string): Partial<SessionTrack> => ({
  state: 'made',
  name,
  track: name,
  is_new: true,
});

/** The batch, whose first tracks have come to this. */
const tracks = (...changes: Partial<SessionTrack>[]) =>
  TRACKS.map((track, index) => ({ ...track, ...changes[index] }));

const news = (session: Partial<Session>): News => ({
  ...NEWS,
  new_tracks: session.tracks?.filter(({ is_new }) => is_new).length ?? 0,
  session: {
    id: 1,
    limit: 0.25,
    highest_price: 0.3,
    started_at: today(14, 2),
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
    steps: [],
    tracks: TRACKS,
    ...session,
  },
});

export const RUNNING = news({
  state: 'running',
  gpu: 'RTX A4000 · 16 GB',
  maybe_rented: true,
  price: 0.19,
  clock: 374,
  cost: 0.02,
  steps: [
    { name: 'waiting', track: null, started: 0, ended: 41 },
    { name: 'starting', track: null, started: 41, ended: 133 },
    { name: 'loading', track: null, started: 133, ended: 300 },
    { name: 'making', track: 1, started: 300, ended: 354.3 },
    { name: 'copying', track: 1, started: 354.3, ended: 354.3 },
    { name: 'making', track: 2, started: 354.3, ended: null },
  ],
  tracks: tracks(made('Harbor Lamp'), { state: 'making' }),
});

export const NO_STOCK = news({
  tries: 7,
  clock: 192,
  steps: [{ name: 'waiting', track: null, started: 0, ended: null }],
});

export const FAILED = news({
  state: 'released',
  gpu: 'RTX A4000 · 16 GB',
  maybe_rented: true,
  price: 0.19,
  ending: 'failed',
  why: 'The model ran out of memory while making the second Glass grid track.',
  released_at: today(14, 19),
  over: true,
  clock: 566,
  cost: 0.03,
  steps: [
    { name: 'waiting', track: null, started: 0, ended: 38 },
    { name: 'starting', track: null, started: 38, ended: 127 },
    { name: 'loading', track: null, started: 127, ended: 300 },
    { name: 'making', track: 1, started: 300, ended: 360 },
    { name: 'copying', track: 1, started: 360, ended: 370 },
    { name: 'making', track: 2, started: 370, ended: 430 },
    { name: 'copying', track: 2, started: 430, ended: 440 },
    { name: 'making', track: 3, started: 440, ended: 500 },
    { name: 'copying', track: 3, started: 500, ended: 511 },
    { name: 'making', track: 4, started: 511, ended: 560 },
    { name: 'releasing', track: null, started: 560, ended: 566 },
  ],
  tracks: tracks(
    made('Harbor Lamp'),
    made('Ash and Amber'),
    made('Thin Wire'),
    { state: 'failed' },
    { state: 'not made' },
    { state: 'not made' },
  ),
});
