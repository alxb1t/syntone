/** A track leaves the library for the list of those that are not for me, and from there comes back or is deleted. */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { fakeTrack as track } from './fakeTrack';
import { HeldServer } from './heldServer';
import type { RemovedTrack } from './library';
import type { Player } from './player';

const NOW = '2026-12-25T18:00:00.000Z';
const OLD: RemovedTrack = {
  id: 'old',
  name: 'Old',
  category: 'Classical',
  mood: 'Calm',
  removed_at: '2026-12-01T12:00:00Z',
};

let server: HeldServer;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) });
  vi.spyOn(Math, 'random').mockReturnValue(0);
  server = new HeldServer();
  server.has({ tracks: [track('a'), track('b')], not_for_me: [OLD] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ids = (player: Player) => player.getState().library?.tracks.map(({ id }) => id);
const removed = (player: Player) => player.getState().library?.not_for_me;
const notSaved = (player: Player) => [...player.getState().notSaved];
const NEW = { id: 'a', name: 'A', category: 'Electronic', mood: 'Calm', removed_at: NOW };

test('a track that is not for me is the first in the list as soon as that is saved', async () => {
  const player = await server.loaded();
  void player.notForMe('a');
  void player.notForMe('a'); // once more before the answer
  expect(ids(player)).toEqual(['a', 'b']);
  await server.answer('/api/tracks/a/not-for-me');
  await server.answer('/api/tracks/a/not-for-me');
  expect(ids(player)).toEqual(['b']);
  expect(removed(player)).toEqual([NEW, OLD]);
  expect(player.getState().track?.id).toBe('b');
  expect(server.waiting()).toEqual([]);
});

test('one that cannot be saved stays, and that is said until it can', async () => {
  const player = await server.loaded();
  void player.notForMe('a');
  await server.answer('/api/tracks/a/not-for-me', 500);
  expect(ids(player)).toEqual(['a', 'b']);
  expect(removed(player)).toEqual([OLD]);
  expect(notSaved(player)).toEqual(['a']);

  void player.notForMe('a');
  expect(notSaved(player)).toEqual([]);
  await server.answer('/api/tracks/a/not-for-me');
  expect(removed(player)).toEqual([NEW, OLD]);
  expect(notSaved(player)).toEqual([]);
});

test('one that another app has removed meanwhile, and that still plays here, is there once', async () => {
  const player = await server.loaded();
  server.has({ tracks: [track('b')], not_for_me: [NEW, OLD] });
  void player.readAgain();
  await server.answer('/api/player');
  expect(player.getState().track?.id).toBe('a');
  void player.notForMe('a');
  await server.answer('/api/tracks/a/not-for-me');
  expect(removed(player)).toEqual([NEW, OLD]);
  expect(player.getState().track?.id).toBe('b');
});

test('a change that was on its way when its track was removed shows in the list', async () => {
  const player = await server.loaded();
  player.setCategory('a', 'Classical');
  const renamed = player.rename('a', 'Rain');
  await vi.waitFor(() => {
    expect(server.waiting()).toContain('/api/tracks/a/name');
  });
  void player.notForMe('a');
  await server.answer('/api/tracks/a/not-for-me');
  expect(removed(player)?.[0]).toMatchObject({ name: 'A', category: 'Classical' });
  await server.answer('/api/tracks/a/name', 200, 'Rain');
  await renamed;
  await server.answer('/api/tracks/a/category', 500);
  expect(removed(player)?.[0]).toMatchObject({ name: 'Rain', category: 'Electronic' });
});

test('one that is brought back stays in the list until the library is read with it', async () => {
  const player = await server.loaded();
  void player.readAgain(); // this read has gone out without it
  const isBack = player.bringBack('old');
  await server.answer('/api/tracks/old/not-for-me');
  server.has({ tracks: [track('old'), ...server.saved.tracks], not_for_me: [] });
  await server.answer('/api/player');
  expect(removed(player)).toEqual([OLD]);
  await server.answer('/api/player');
  expect(await isBack).toBe(true);
  expect(removed(player)).toEqual([]);
  expect(ids(player)).toEqual(['old', 'a', 'b']);
});

test('one that is brought back does not vanish when the library cannot be read then', async () => {
  const player = await server.loaded();
  const isBack = player.bringBack('old');
  await server.answer('/api/tracks/old/not-for-me');
  await server.answer('/api/player', 500);
  expect(await isBack).toBe(false);
  expect(removed(player)).toEqual([OLD]);

  server.has({ tracks: [track('old'), ...server.saved.tracks], not_for_me: [] });
  const again = player.bringBack('old');
  await server.answer('/api/tracks/old/not-for-me');
  await server.answer('/api/player');
  expect(await again).toBe(true);
  expect(removed(player)).toEqual([]);
  expect(ids(player)).toEqual(['old', 'a', 'b']);
});

test('a track that is brought back says nothing of what was not saved before', async () => {
  const player = await server.loaded();
  player.setCategory('a', 'Classical');
  void player.notForMe('a');
  await server.answer('/api/tracks/a/not-for-me');
  await server.answer('/api/tracks/a/category', 500);
  void player.bringBack('a');
  await server.answer('/api/tracks/a/not-for-me');
  await server.answer('/api/player');
  expect(ids(player)).toContain('a');
  expect(notSaved(player)).toEqual([]);
});

test('a track that is brought back is there once the server has saved it, and the sound goes on', async () => {
  const player = await server.loaded();
  const isBack = player.bringBack('old');
  expect(server.open).toMatchObject([{ address: '/api/tracks/old/not-for-me', method: 'DELETE' }]);
  expect(ids(player)).toEqual(['a', 'b']);

  const back = track('old', { liked: true });
  server.has({ tracks: [back, ...server.saved.tracks], not_for_me: [] });
  await server.answer('/api/tracks/old/not-for-me');
  await server.answer('/api/player');
  expect(await isBack).toBe(true);
  expect(player.getState().library?.tracks[0]).toEqual(back);
  expect(removed(player)).toEqual([]);
  expect(player.getState().track?.id).toBe('a');
});

test('one that is deleted leaves the list as soon as that is done', async () => {
  const player = await server.loaded();
  const isDeleted = player.deleteTrack('old');
  expect(server.open).toMatchObject([{ address: '/api/tracks/old', method: 'DELETE' }]);
  expect(removed(player)).toEqual([OLD]);
  await server.answer('/api/tracks/old');
  expect(await isDeleted).toBe(true);
  expect(removed(player)).toEqual([]);
  expect(ids(player)).toEqual(['a', 'b']);
  expect(player.getState().track?.id).toBe('a');
});

test.each([
  ['brought back', 'bringBack', '/api/tracks/old/not-for-me'],
  ['deleted', 'deleteTrack', '/api/tracks/old'],
] as const)(
  'one that cannot be %s stays in the list, and that is said',
  async (_, what, address) => {
    const player = await server.loaded();
    const before = player.getState();
    const isDone = player[what]('old');
    await server.answer(address, 500);
    expect(await isDone).toBe(false);
    expect(player.getState()).toBe(before);
    expect(server.waiting()).toEqual([]);
  },
);

test('a read that began before it was deleted does not bring it back', async () => {
  const player = await server.loaded();
  void player.readAgain();
  void player.deleteTrack('old');
  await server.answer('/api/tracks/old');
  server.has({ not_for_me: [] });
  await server.answer('/api/player'); // with it
  expect(removed(player)).toEqual([]);
  await server.answer('/api/player');
  expect(removed(player)).toEqual([]);
});

test('one that still played here gives way when it is deleted, and is not gone back to', async () => {
  const player = await server.loaded();
  player.next();
  server.has({ tracks: [track('b')], not_for_me: [NEW, OLD] });
  player.previous();
  void player.readAgain();
  await server.answer('/api/player');
  expect(player.getState().track?.id).toBe('a');
  void player.deleteTrack('a');
  await server.answer('/api/tracks/a');
  expect(player.getState()).toMatchObject({ track: { id: 'b' }, hasPrevious: false });
});

test('one of an audition that could not be removed is gone back to again', async () => {
  const player = await server.loaded();
  player.next();
  player.endAudition(['b'], false);
  expect(player.getState()).toMatchObject({ track: { id: 'a' }, hasPrevious: true });
  player.putBack('b');
  expect(player.getState().track?.id).toBe('a');
  player.previous();
  expect(player.getState().track?.id).toBe('b');
  player.previous();
  expect(player.getState()).toMatchObject({ track: { id: 'a' }, hasPrevious: false });
});
