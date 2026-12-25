import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Library, Track } from './library';
import { Player } from './player';

const ALL = { favourites: false, category: null, mood: null };
const CLASSICAL = { ...ALL, category: 'Classical' };

const track = (id: string, changes: Partial<Track> = {}): Track => ({
  id,
  name: id.toUpperCase(),
  category: 'Electronic',
  mood: 'Calm',
  length: 300,
  loudness: null,
  liked: false,
  ...changes,
});

/** What the server has now. */
let saved: Library;
/** Every request that waits for its answer, the oldest first. A read is answered with what the server had at its time. */
let open: { address: string; answer: (status?: number) => Promise<void> }[];

beforeEach(() => {
  vi.spyOn(console, 'error').mockReturnValue();
  saved = {
    categories: ['Electronic', 'Classical'].map((name) => ({ name, hue: 0 })),
    moods: ['Calm', 'Steady'],
    tracks: [track('a')],
    selection: ALL,
    pulse: 'Low',
  };
  open = [];
  vi.stubGlobal('fetch', (address: string) => {
    const body = JSON.stringify(saved);
    return new Promise<Response>((resolve) => {
      const answer = async (status = 200) => {
        open = open.filter((request) => request.answer !== answer);
        resolve(new Response(address === '/api/player' ? body : null, { status }));
        await settle();
      };
      open.push({ address, answer });
    });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = () => new Promise((resolve) => setTimeout(resolve));
const waiting = () => open.map(({ address }) => address);
/** Answers the oldest request to this address. */
async function answer(address: string, status?: number) {
  const request = open.find((request) => request.address === address);
  if (!request) throw new Error(`${address} was not asked for`);
  await request.answer(status);
}

async function loaded() {
  const player = new Player();
  void player.load();
  await answer('/api/player');
  return player;
}

const ids = (player: Player) => player.getState().library?.tracks.map(({ id }) => id);

test('new tracks are there, and the track, the selection and the pulse of this page stay', async () => {
  const player = await loaded();
  player.setPulse('High');
  saved = {
    ...saved,
    tracks: [track('c', { category: 'Classical' }), track('b'), ...saved.tracks],
    selection: CLASSICAL, // the other app's
    pulse: 'Off',
  };
  void player.readAgain();
  await answer('/api/player');

  const { library, track: current, pulse, playing } = player.getState();
  expect(ids(player)).toEqual(['c', 'b', 'a']);
  expect(library?.selection).toEqual(ALL);
  expect([current?.id, pulse, playing]).toEqual(['a', 'High', false]);
});

test.each([
  ['the library was empty', [], ALL],
  ['nothing matched the selection', [track('a')], CLASSICAL],
])('when %s, a track that matches is the current one, paused', async (_, tracks, selection) => {
  saved = { ...saved, tracks, selection };
  const player = await loaded();
  expect(player.getState().track).toBeUndefined();

  saved = { ...saved, tracks: [track('b', { category: 'Classical' }), ...tracks] };
  void player.readAgain();
  await answer('/api/player');
  expect(player.getState()).toMatchObject({ track: { id: 'b' }, playing: false });
});

test('a read that fails leaves everything as it is, and the next one counts', async () => {
  const player = await loaded();
  const before = player.getState();
  saved = { ...saved, tracks: [track('b'), ...saved.tracks] };
  void player.readAgain();
  await answer('/api/player', 500);
  expect(player.getState()).toBe(before);

  void player.readAgain();
  await answer('/api/player');
  expect(ids(player)).toEqual(['b', 'a']);
});

test('a like on its way to the server is not overwritten, one of the other app is taken over', async () => {
  saved = { ...saved, tracks: [track('a'), track('b')] };
  const player = await loaded();
  player.setLiked('a', true);
  saved = { ...saved, tracks: [track('a'), track('b', { liked: true })] };
  void player.readAgain();
  await answer('/api/player');
  const liked = () => player.getState().library?.tracks.map(({ liked }) => liked);
  expect(liked()).toEqual([true, true]);

  // When it cannot be saved it goes back, as it does without a read.
  await answer('/api/tracks/a/liked', 500);
  expect(liked()).toEqual([false, true]);
});

test('what is saved during a read is newer than its answer, so the library is read once more', async () => {
  saved = { ...saved, tracks: [track('a'), track('b')] };
  const player = await loaded();
  void player.readAgain(); // its answer has neither of these
  player.setLiked('a', true);
  void player.notForMe('b');
  saved = { ...saved, tracks: [track('a', { liked: true })] };
  await answer('/api/tracks/a/liked');
  await answer('/api/tracks/b/not-for-me');
  const seen: unknown[] = [];
  player.subscribe(() => seen.push(ids(player)));
  await answer('/api/player');
  expect(seen).toEqual([]);
  await answer('/api/player');

  expect(player.getState().library?.tracks).toEqual([track('a', { liked: true })]);
  expect(waiting()).toEqual([]);
});

test('a track that lands during a read is not missed, and there is one read at a time', async () => {
  const player = await loaded();
  void player.readAgain();
  saved = { ...saved, tracks: [track('b'), ...saved.tracks] };
  void player.readAgain();
  void player.readAgain();
  expect(waiting()).toEqual(['/api/player']);
  await answer('/api/player');
  expect(waiting()).toEqual(['/api/player']);
  await answer('/api/player');
  expect(ids(player)).toEqual(['b', 'a']);
  expect(waiting()).toEqual([]);
});

test('so it is while the library is loaded for the first time', async () => {
  const player = new Player();
  void player.load();
  saved = { ...saved, tracks: [track('b')] };
  void player.readAgain();
  await answer('/api/player');
  await answer('/api/player');
  expect(ids(player)).toEqual(['b']);
  expect(waiting()).toEqual([]);
});

test('the current track stays when the other app has removed it, and counts no more', async () => {
  const player = await loaded();
  saved = { ...saved, tracks: [track('b')] };
  void player.readAgain();
  await answer('/api/player');
  expect(ids(player)).toEqual(['b']);
  expect(player.getState().track?.id).toBe('a');

  player.next();
  expect(player.getState().track?.id).toBe('b');
  player.previous();
  expect(player.getState().track?.id).toBe('a');
});

test.each([false, true])(
  'the heart of a current track that the other app has removed shows what it saves, from %s',
  async (before) => {
    saved = { ...saved, tracks: [track('a', { liked: before })] };
    const player = await loaded();
    saved = { ...saved, tracks: [track('b')] };
    void player.readAgain();
    await answer('/api/player');
    const liked = () => player.getState().track?.liked;

    player.setLiked('a', !before);
    expect(liked()).toBe(!before);
    await answer('/api/tracks/a/liked');
    player.setLiked('a', before);
    expect(liked()).toBe(before);
    await answer('/api/tracks/a/liked', 500);
    expect(liked()).toBe(!before);
    expect(ids(player)).toEqual(['b']);
  },
);
