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

test('one that is brought back leaves the list as soon as that is saved', async () => {
  const player = await server.loaded();
  const isBack = player.bringBack('old');
  expect(removed(player)).toEqual([OLD]);
  await server.answer('/api/tracks/old/not-for-me');
  expect(removed(player)).toEqual([]);

  server.has({ tracks: [track('old'), ...server.saved.tracks], not_for_me: [] });
  void player.readAgain(); // the first read has gone out without it
  await server.answer('/api/player');
  await server.answer('/api/player');
  expect(await isBack).toBe(true);
  expect(ids(player)).toEqual(['old', 'a', 'b']);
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

test('one that cannot be deleted stays in the list', async () => {
  const player = await server.loaded();
  const before = player.getState();
  const isDeleted = player.deleteTrack('old');
  await server.answer('/api/tracks/old', 500);
  expect(await isDeleted).toBe(false);
  expect(player.getState()).toBe(before);
});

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
