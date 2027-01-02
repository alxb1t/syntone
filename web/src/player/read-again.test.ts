import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { fakeTrack as track } from './fakeTrack';
import { ALL, HeldServer } from './heldServer';
import { Player } from './player';

const CLASSICAL = { ...ALL, category: 'Classical' };

let server: HeldServer;
beforeEach(() => {
  server = new HeldServer();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ids = (player: Player) => player.getState().library?.tracks.map(({ id }) => id);

test('new tracks are there, and the track and the selection of this page stay', async () => {
  const player = await server.loaded();
  server.has({
    tracks: [track('c', { category: 'Classical' }), track('b'), ...server.saved.tracks],
    selection: CLASSICAL, // the other app's
  });
  void player.readAgain();
  await server.answer('/api/player');

  const { library, track: current, playing } = player.getState();
  expect(ids(player)).toEqual(['c', 'b', 'a']);
  expect(library?.selection).toEqual(ALL);
  expect([current?.id, playing]).toEqual(['a', false]);
});

test.each([
  ['the library was empty', [], ALL],
  ['nothing matched the selection', [track('a')], CLASSICAL],
])('when %s, a track that matches is the current one, paused', async (_, tracks, selection) => {
  server.has({ tracks, selection });
  const player = await server.loaded();
  expect(player.getState().track).toBeUndefined();

  server.has({ tracks: [track('b', { category: 'Classical' }), ...tracks] });
  void player.readAgain();
  await server.answer('/api/player');
  expect(player.getState()).toMatchObject({ track: { id: 'b' }, playing: false });
});

test('a read that fails leaves everything as it is, and the next one counts', async () => {
  const player = await server.loaded();
  const before = player.getState();
  server.has({ tracks: [track('b'), ...server.saved.tracks] });
  void player.readAgain();
  await server.answer('/api/player', 500);
  expect(player.getState()).toBe(before);

  void player.readAgain();
  await server.answer('/api/player');
  expect(ids(player)).toEqual(['b', 'a']);
});

test('what a read does not change stays the very same, so that nobody has to look at it again', async () => {
  const gone = {
    id: 'x',
    name: 'X',
    category: 'Classical',
    mood: 'Calm',
    removed_at: '2026-12-20',
  };
  server.has({ tracks: [track('a'), track('b')], not_for_me: [gone] });
  const player = await server.loaded();
  const before = player.getState().library;
  server.has({ revision: 'another' });
  void player.readAgain();
  await server.answer('/api/player');
  const same = player.getState().library;
  expect(same?.revision).toBe('another');
  for (const part of ['categories', 'moods', 'pulses', 'tracks', 'not_for_me'] as const)
    expect(same?.[part], part).toBe(before?.[part]);

  // One has come, one is another now, and the third is where it was not.
  server.has({ tracks: [track('c'), track('a', { mood: 'Steady' }), track('b')] });
  void player.readAgain();
  await server.answer('/api/player');
  const after = player.getState().library;
  expect(after?.tracks).toEqual(server.saved.tracks);
  expect(after?.tracks[2]).toBe(before?.tracks[1]);
  expect(after?.categories).toBe(before?.categories);
});

test('nobody is told when nothing has changed, and of a like, and the read after it, once each', async () => {
  server.has({ tracks: [track('a'), track('b')] });
  vi.spyOn(Math, 'random').mockReturnValue(0);
  const player = await server.loaded();
  expect(player.getState().track?.id).toBe('a');
  let told = 0;
  player.subscribe(() => told++);
  player.previous();
  expect(told).toBe(0);
  player.setLiked('b', true);
  expect(told).toBe(1);
  void player.readAgain();
  await server.answer('/api/player');
  expect(told).toBe(2);
});

test('a like on its way to the server is not overwritten, one of the other app is taken over', async () => {
  server.has({ tracks: [track('a'), track('b')] });
  const player = await server.loaded();
  player.setLiked('a', true);
  server.has({ tracks: [track('a'), track('b', { liked: true })] });
  void player.readAgain();
  await server.answer('/api/player');
  const liked = () => player.getState().library?.tracks.map(({ liked }) => liked);
  expect(liked()).toEqual([true, true]);

  // When it cannot be saved it goes back, as it does without a read.
  await server.answer('/api/tracks/a/liked', 500);
  expect(liked()).toEqual([false, true]);
});

test('what is saved during a read is newer than its answer, so the library is read once more', async () => {
  server.has({ tracks: [track('a'), track('b')] });
  const player = await server.loaded();
  void player.readAgain(); // its answer has neither of these
  player.setLiked('a', true);
  void player.notForMe('b');
  server.has({ tracks: [track('a', { liked: true })] });
  await server.answer('/api/tracks/a/liked');
  await server.answer('/api/tracks/b/not-for-me');
  const seen: unknown[] = [];
  player.subscribe(() => seen.push(ids(player)));
  await server.answer('/api/player');
  expect(seen).toEqual([]);
  await server.answer('/api/player');

  expect(player.getState().library?.tracks).toEqual([track('a', { liked: true })]);
  expect(server.waiting()).toEqual([]);
});

test('a track that lands during a read is not missed, and there is one read at a time', async () => {
  const player = await server.loaded();
  void player.readAgain();
  server.has({ tracks: [track('b'), ...server.saved.tracks] });
  void player.readAgain();
  void player.readAgain();
  expect(server.waiting()).toEqual(['/api/player']);
  await server.answer('/api/player');
  expect(server.waiting()).toEqual(['/api/player']);
  await server.answer('/api/player');
  expect(ids(player)).toEqual(['b', 'a']);
  expect(server.waiting()).toEqual([]);
});

test('so it is while the library is loaded for the first time', async () => {
  const player = new Player();
  void player.load();
  server.has({ tracks: [track('b')] });
  void player.readAgain();
  await server.answer('/api/player');
  await server.answer('/api/player');
  expect(ids(player)).toEqual(['b']);
  expect(server.waiting()).toEqual([]);
});

test.each(['load', 'readAgain'] as const)(
  'a track that lands at the moment %s shows its answer is not missed',
  async (what) => {
    const player = what === 'load' ? new Player() : await server.loaded();
    const stop = player.subscribe(() => {
      stop();
      server.has({ tracks: [track('b'), ...server.saved.tracks] });
      void player.readAgain();
    });
    void player[what]();
    await server.answer('/api/player');
    expect(server.waiting()).toEqual(['/api/player']);
    await server.answer('/api/player');
    expect(ids(player)).toEqual(['b', 'a']);
  },
);

test('the current track stays when the other app has removed it, and counts no more', async () => {
  const player = await server.loaded();
  server.has({ tracks: [track('b')] });
  void player.readAgain();
  await server.answer('/api/player');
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
    server.has({ tracks: [track('a', { liked: before })] });
    const player = await server.loaded();
    server.has({ tracks: [track('b')] });
    void player.readAgain();
    await server.answer('/api/player');
    const liked = () => player.getState().track?.liked;

    player.setLiked('a', !before);
    expect(liked()).toBe(!before);
    await server.answer('/api/tracks/a/liked');
    player.setLiked('a', before);
    expect(liked()).toBe(before);
    await server.answer('/api/tracks/a/liked', 500);
    expect(liked()).toBe(!before);
    expect(ids(player)).toEqual(['b']);
  },
);
