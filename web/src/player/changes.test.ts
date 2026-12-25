/** What is put right by hand in a track: its name, its category and its mood. */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { fakeTrack as track } from './fakeTrack';
import { ALL, HeldServer } from './heldServer';
import type { Player } from './player';

let server: HeldServer;
beforeEach(() => {
  server = new HeldServer();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** What the page shows of a track. */
const shown = (player: Player, id = 'a') =>
  player.getState().library?.tracks.find((track) => track.id === id);
const notSaved = (player: Player) => [...player.getState().notSaved];

test('another category and mood show at once, also of the current track, and are saved', async () => {
  const player = await server.loaded();
  player.setCategory('a', 'Classical');
  player.setMood('a', 'Steady');
  const changed = { category: 'Classical', mood: 'Steady' };
  expect(shown(player)).toMatchObject(changed);
  expect(player.getState().track).toMatchObject({ id: 'a', ...changed });
  expect(server.open).toMatchObject([
    { address: '/api/tracks/a/category', method: 'PUT', sent: 'Classical' },
    { address: '/api/tracks/a/mood', method: 'PUT', sent: 'Steady' },
  ]);

  player.setMood('a', 'Steady'); // it is that already
  expect(server.open).toHaveLength(2);
});

test('of quick changes one waits for the other, and a read meanwhile takes none back', async () => {
  const player = await server.loaded();
  for (const mood of ['Steady', 'Calm', 'Steady', 'Calm']) player.setMood('a', mood);
  expect(server.waiting()).toEqual(['/api/tracks/a/mood']);
  player.setCategory('a', 'Classical');
  void player.readAgain();
  await server.answer('/api/player');
  expect(shown(player)).toMatchObject({ category: 'Classical', mood: 'Calm' });

  await server.answer('/api/tracks/a/mood');
  expect(server.open).toMatchObject([
    { address: '/api/tracks/a/category' },
    { address: '/api/tracks/a/mood', sent: 'Calm' },
  ]);
});

test('one that cannot be saved goes back, and that is said until the next change', async () => {
  const player = await server.loaded();
  player.setCategory('a', 'Classical');
  await server.answer('/api/tracks/a/category', 500);
  expect(shown(player)?.category).toBe('Electronic');
  expect(notSaved(player)).toEqual(['a']);

  player.setMood('a', 'Steady');
  expect(notSaved(player)).toEqual([]);
  await server.answer('/api/tracks/a/mood');
  expect(shown(player)).toMatchObject({ category: 'Electronic', mood: 'Steady' });
  expect(notSaved(player)).toEqual([]);

  player.setLiked('a', true);
  await server.answer('/api/tracks/a/liked', 500);
  expect(notSaved(player)).toEqual(['a']);
});

test('a track that leaves the selection by its change stays the current one, but counts no more', async () => {
  server.has({
    tracks: [track('a'), track('b')],
    selection: { ...ALL, category: 'Electronic' },
  });
  vi.spyOn(Math, 'random').mockReturnValue(0);
  const player = await server.loaded();
  player.setCategory('a', 'Classical');
  expect(player.getState().track?.id).toBe('a');
  player.next();
  expect(player.getState().track?.id).toBe('b');
  player.next();
  expect(player.getState().track?.id).toBe('b');
});

test.each([
  ['category', { ...ALL, category: 'Classical' }],
  ['like', { ...ALL, favourites: true }],
])('when nothing matched, a track that does by its new %s is there', async (what, selection) => {
  server.has({ selection });
  const player = await server.loaded();
  expect(player.getState().track).toBeUndefined();
  if (what === 'like') player.setLiked('a', true);
  else player.setCategory('a', 'Classical');
  expect(player.getState()).toMatchObject({ track: { id: 'a' }, playing: false });
});

test('a new name shows once the server has it, as the server has it', async () => {
  const player = await server.loaded();
  const renamed = player.rename('a', ' Rain ');
  await vi.waitFor(() => {
    expect(server.open).toMatchObject([
      { address: '/api/tracks/a/name', method: 'PUT', sent: ' Rain ' },
    ]);
  });
  expect(shown(player)?.name).toBe('A');
  await server.answer('/api/tracks/a/name', 200, 'Rain');
  expect(await renamed).toBe(true);
  expect(shown(player)?.name).toBe('Rain');
  expect(player.getState().track?.name).toBe('Rain');
});

test('one name waits for the other, also after one that could not be saved', async () => {
  const player = await server.loaded();
  const [one, other] = [player.rename('a', 'One'), player.rename('a', 'Other')];
  await vi.waitFor(() => {
    expect(server.open).toMatchObject([{ sent: 'One' }]);
  });
  await server.answer('/api/tracks/a/name', 500);
  expect(await one).toBe(false);
  expect(shown(player)?.name).toBe('A');
  expect(notSaved(player)).toEqual(['a']);
  player.forgetNotSaved('a');
  expect(notSaved(player)).toEqual([]);

  expect(server.open).toMatchObject([{ sent: 'Other' }]);
  await server.answer('/api/tracks/a/name', 200, 'Other');
  expect(await other).toBe(true);
  expect(shown(player)?.name).toBe('Other');
});

test('a name does not wait for the one of another track', async () => {
  server.has({ tracks: [track('a'), track('b')] });
  const player = await server.loaded();
  void player.rename('a', 'One');
  const renamed = player.rename('b', 'Other');
  await vi.waitFor(() => {
    expect(server.waiting()).toEqual(['/api/tracks/a/name', '/api/tracks/b/name']);
  });
  await server.answer('/api/tracks/b/name', 200, 'Other');
  expect(await renamed).toBe(true);
  expect(shown(player, 'b')?.name).toBe('Other');
});

test('a read that began before the new name was saved does not take it back', async () => {
  const player = await server.loaded();
  void player.readAgain();
  const renamed = player.rename('a', 'Rain');
  await vi.waitFor(() => {
    expect(server.waiting()).toContain('/api/tracks/a/name');
  });
  server.has({ tracks: [track('a', { name: 'Rain' })] });
  await server.answer('/api/tracks/a/name', 200, 'Rain');
  await renamed;
  await server.answer('/api/player'); // without it
  expect(shown(player)?.name).toBe('Rain');
  await server.answer('/api/player');
  expect(shown(player)?.name).toBe('Rain');
});

test('a like that is saved has judged the track, also once it is taken back', async () => {
  const player = await server.loaded();
  player.setLiked('a', true);
  await server.answer('/api/tracks/a/liked', 500);
  expect(shown(player)).toMatchObject({ liked: false, heard: false });

  player.setLiked('a', true);
  await server.answer('/api/tracks/a/liked');
  player.setLiked('a', false);
  await server.answer('/api/tracks/a/liked');
  expect(shown(player)).toMatchObject({ liked: false, heard: true });
});
