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
const A = '/api/tracks/a/not-for-me';
const NEW = { id: 'a', name: 'A', category: 'Electronic', mood: 'Calm', removed_at: NOW };

test('a track that is not for me is the first in the list at the press, before it is saved', async () => {
  const player = await server.loaded();
  const list = removed(player);
  expect(list).toEqual([OLD]);
  void player.notForMe('a');
  const isOut = () => {
    expect(ids(player)).toEqual(['b']);
    expect(removed(player)).toEqual([NEW, OLD]);
    expect(player.getState()).toMatchObject({ track: { id: 'b' }, hasPrevious: false });
  };
  isOut();
  void player.notForMe('a'); // once more before the answer
  expect(server.open).toMatchObject([{ address: A, method: 'PUT' }]);
  await server.answer(A);
  isOut();
  expect(server.waiting()).toEqual([]);
});

test('one that cannot be saved is back at its old place, and that is said until it can', async () => {
  server.has({ tracks: [track('c'), track('a'), track('b')] });
  const player = await server.loaded();
  player.next(); // from c
  expect(player.getState().track?.id).toBe('a');
  void player.notForMe('a');
  expect(player.getState().track?.id).toBe('b');
  await server.answer(A, 500);
  expect(ids(player)).toEqual(['c', 'a', 'b']);
  expect(removed(player)).toEqual([OLD]);
  expect(notSaved(player)).toEqual(['a']);
  expect(player.getState().track?.id).toBe('b'); // what plays now plays on
  player.previous();
  expect(player.getState().track?.id).toBe('a');
  player.previous();
  expect(player.getState()).toMatchObject({ track: { id: 'c' }, hasPrevious: false });

  void player.notForMe('a');
  expect(notSaved(player)).toEqual([]);
  await server.answer(A);
  expect(removed(player)).toEqual([NEW, OLD]);
  expect(notSaved(player)).toEqual([]);
});

test('it is not there again when the library is read before the answer, nor in the order', async () => {
  const player = await server.loaded();
  void player.notForMe('a');
  void player.readAgain();
  server.has({ tracks: [track('c'), ...server.saved.tracks] });
  await server.answer('/api/player'); // it has a still
  expect(ids(player)).toEqual(['b']);
  expect(removed(player)).toEqual([NEW, OLD]);
  void player.readAgain();
  await server.answer('/api/player');
  expect(ids(player)).toEqual(['c', 'b']);
  for (let time = 0; time < 4; time++) {
    player.next();
    expect(player.getState().track?.id).not.toBe('a');
  }

  await server.answer(A, 500);
  expect(ids(player)).toEqual(['c', 'a', 'b']);
  expect(removed(player)).toEqual([OLD]);
});

test('a refusal is of no matter when it was removed elsewhere meanwhile', async () => {
  const player = await server.loaded();
  void player.notForMe('a');
  const elsewhere = { ...NEW, removed_at: '2026-12-25T17:59:00Z' };
  server.has({ tracks: [track('b')], not_for_me: [elsewhere, OLD] });
  void player.readAgain();
  await server.answer('/api/player');
  expect(removed(player)).toEqual([elsewhere, OLD]);
  await server.answer(A, 500);
  expect(ids(player)).toEqual(['b']);
  expect(removed(player)).toEqual([elsewhere, OLD]);
  expect(player.getState()).toMatchObject({ track: { id: 'b' }, hasPrevious: false });
  expect(notSaved(player)).toEqual([]);
});

test.each([true, false])(
  'one that the server does not know any more is gone for good (the library was read: %s)',
  async (isRead) => {
    const player = await server.loaded();
    void player.notForMe('a');
    if (isRead) {
      server.has({ tracks: [track('b')] });
      void player.readAgain();
      await server.answer('/api/player');
      expect(removed(player)).toEqual([OLD]);
    }
    await server.answer(A, 404);
    expect(ids(player)).toEqual(['b']);
    expect(removed(player)).toEqual([OLD]);
    expect(player.getState()).toMatchObject({ track: { id: 'b' }, hasPrevious: false });
    expect(notSaved(player)).toEqual([]);
  },
);

test('when only the answer was lost, the next read tells, and it is as if it had come', async () => {
  const player = await server.loaded();
  void player.notForMe('a');
  await server.answer(A, 500);
  expect(notSaved(player)).toEqual(['a']);
  player.previous();
  expect(player.getState().track?.id).toBe('a');
  server.has({ tracks: [track('b')], not_for_me: [NEW, OLD] });
  void player.readAgain();
  await server.answer('/api/player');
  expect(removed(player)).toEqual([NEW, OLD]);
  expect(player.getState()).toMatchObject({ track: { id: 'b' }, hasPrevious: false });
  expect(notSaved(player)).toEqual([]);
});

test.each([
  ['while it is being saved', true],
  ['before the press', false],
])(
  'one that is gone from the library and from the list %s is out, whatever the answer is',
  async (_, isPressed) => {
    const player = await server.loaded();
    if (isPressed) void player.notForMe('a');
    server.has({ tracks: [track('b')] });
    void player.readAgain();
    await server.answer('/api/player');
    if (!isPressed) void player.notForMe('a'); // it is the current one still
    await server.answer(A, 500);
    expect(ids(player)).toEqual(['b']);
    expect(removed(player)).toEqual([OLD]);
    expect(player.getState()).toMatchObject({ track: { id: 'b' }, hasPrevious: false });
    expect(notSaved(player)).toEqual([]);
  },
);

test.each([200, 500])(
  'a verdict that is refused while the track is being removed leaves that to its own answer, %i',
  async (status) => {
    const player = await server.loaded();
    player.next();
    player.endAudition(['b'], false);
    void player.notForMe('b');
    player.putBack('b');
    player.previous();
    expect(player.getState()).toMatchObject({ track: { id: 'a' }, hasPrevious: false });
    player.next();
    await server.answer('/api/tracks/b/not-for-me', status);
    player.previous();
    expect(player.getState().track?.id).toBe(status === 200 ? 'a' : 'b');
  },
);

test('nor does a refused verdict bring back a track that the library has no more', async () => {
  const player = await server.loaded();
  player.next();
  player.endAudition(['b'], false);
  server.has({ tracks: [track('a')] });
  void player.readAgain();
  await server.answer('/api/player');
  player.putBack('b');
  player.previous();
  expect(player.getState()).toMatchObject({ track: { id: 'a' }, hasPrevious: false });
});

test.each([500, 200])(
  'what is said of it after the refusal does not keep it, when it was saved after all: a like, %i',
  async (status) => {
    const player = await server.loaded();
    player.setLiked('a', true);
    void player.notForMe('a');
    await server.answer(A, 500);
    player.previous();
    await server.answer('/api/tracks/a/liked', status);
    expect(notSaved(player)).toEqual(['a']);
    server.has({ tracks: [track('b')], not_for_me: [NEW, OLD] });
    void player.readAgain();
    await server.answer('/api/player');
    expect(player.getState()).toMatchObject({ track: { id: 'b' }, hasPrevious: false });
    expect(notSaved(player)).toEqual([]);
  },
);

test('of two that were removed, the one that was refused comes back', async () => {
  server.has({ tracks: [track('a'), track('b'), track('c')] });
  const player = await server.loaded();
  void player.notForMe('a');
  void player.notForMe('b');
  expect(ids(player)).toEqual(['c']);
  expect(removed(player)?.map(({ id }) => id)).toEqual(['b', 'a', 'old']);
  await server.answer(A, 500);
  await server.answer('/api/tracks/b/not-for-me');
  expect(ids(player)).toEqual(['a', 'c']);
  expect(removed(player)?.map(({ id }) => id)).toEqual(['b', 'old']);
  expect(player.getState().track?.id).toBe('c');
  player.previous();
  expect(player.getState()).toMatchObject({ track: { id: 'a' }, hasPrevious: false });
});

test('among other tracks, chosen meanwhile, it is gone back to, and not chosen', async () => {
  server.has({
    tracks: [track('a'), track('b', { mood: 'Steady' }), track('c', { mood: 'Steady' })],
  });
  const player = await server.loaded();
  void player.notForMe('a');
  player.choose({ favourites: false, category: null, mood: 'Steady' });
  player.next();
  const now = player.getState().track?.id;
  await server.answer(A, 500);
  expect(player.getState().track?.id).toBe(now);
  for (let time = 0; time < 4; time++) {
    player.next();
    expect(player.getState().track?.id).not.toBe('a');
  }
  while (player.getState().hasPrevious) player.previous();
  expect(player.getState().track?.id).toBe('a');
});

test('the only one is the current one again when it was refused, and stays paused', async () => {
  server.has({ tracks: [track('a')] });
  const player = await server.loaded();
  void player.notForMe('a');
  expect(player.getState().track).toBeUndefined();
  await server.answer(A, 500);
  expect(player.getState()).toMatchObject({ track: { id: 'a' }, playing: false });
});

test('what is pressed in the list before the answer waits for it', async () => {
  const player = await server.loaded();
  void player.notForMe('a');
  const isBack = player.bringBack('a');
  expect(server.open).toMatchObject([{ method: 'PUT' }]);
  expect(removed(player)).toEqual([NEW, OLD]);
  await server.answer(A);
  expect(server.open).toMatchObject([{ address: A, method: 'DELETE' }]);
  await server.answer(A);
  await server.answer('/api/player');
  expect(await isBack).toBe(true);
  expect(ids(player)).toEqual(['a', 'b']);

  void player.notForMe('a');
  const isDeleted = player.deleteTrack('a');
  await server.answer(A);
  await server.answer('/api/tracks/a');
  expect(await isDeleted).toBe(true);
  expect(ids(player)).toEqual(['b']);
  expect(removed(player)).toEqual([OLD]);
});

test('one that is brought back before its removal is refused is back, without a word', async () => {
  const player = await server.loaded();
  void player.notForMe('a');
  const isBack = player.bringBack('a');
  await server.answer(A, 500);
  expect(ids(player)).toEqual(['a', 'b']);
  expect(notSaved(player)).toEqual([]);
  await server.answer(A); // the server may have taken the first one all the same
  await server.answer('/api/player');
  expect(await isBack).toBe(true);
  expect(notSaved(player)).toEqual([]);
  expect(ids(player)).toEqual(['a', 'b']);
});

test('one that another app has removed meanwhile, and that still plays here, is there once', async () => {
  const player = await server.loaded();
  server.has({ tracks: [track('b')], not_for_me: [NEW, OLD] });
  void player.readAgain();
  await server.answer('/api/player');
  expect(player.getState().track?.id).toBe('a');
  void player.notForMe('a');
  await server.answer(A);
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
  await server.answer(A);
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
  await server.answer(A);
  await server.answer('/api/tracks/a/category', 500);
  void player.bringBack('a');
  await server.answer(A);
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

test('so it is when the audition has said twice that it is removed: at its end, and when it is left', async () => {
  server.has({ tracks: [track('a')] });
  const player = await server.loaded();
  player.endAudition(['a'], true);
  player.endAudition(['a'], false);
  expect(player.getState().track).toBeUndefined();
  player.putBack('a');
  expect(player.getState()).toMatchObject({ track: { id: 'a' }, hasPrevious: false });
});

test('when only the answer to its verdict was lost, the next read tells, and it is not gone back to', async () => {
  const player = await server.loaded();
  player.next();
  player.endAudition(['b'], false);
  player.putBack('b');
  expect(player.getState()).toMatchObject({ track: { id: 'a' }, hasPrevious: true });
  server.has({ tracks: [track('a')], not_for_me: [{ ...NEW, id: 'b', name: 'B' }, OLD] });
  void player.readAgain();
  await server.answer('/api/player');
  player.previous();
  expect(player.getState()).toMatchObject({ track: { id: 'a' }, hasPrevious: false });
});

test('so it is not while an Undo waits: that one’s answer decides whether it is gone back to', async () => {
  const player = await server.loaded();
  player.next();
  player.verdictGiven('b');
  player.endAudition(['b'], false);
  player.verdictGiven('b'); // the Undo
  player.putBack('b');
  const B = { ...NEW, id: 'b', name: 'B' };
  server.has({ tracks: [track('a')], not_for_me: [B, OLD] });
  player.verdictAnswered('b', false);
  await server.answer('/api/player');
  expect(removed(player)).toEqual([B, OLD]);

  server.has({ tracks: [track('a'), track('b')], not_for_me: [OLD] });
  player.verdictAnswered('b', true);
  await server.answer('/api/player');
  expect(ids(player)).toEqual(['a', 'b']);
  player.previous();
  expect(player.getState()).toMatchObject({ track: { id: 'b' }, hasPrevious: true });
});

test('and when that Undo is not saved either, the read after it tells', async () => {
  const player = await server.loaded();
  player.next();
  player.verdictGiven('b');
  player.endAudition(['b'], false);
  player.verdictGiven('b'); // the Undo
  player.putBack('b');
  server.has({ tracks: [track('a')], not_for_me: [{ ...NEW, id: 'b', name: 'B' }, OLD] });
  player.verdictAnswered('b', false);
  await server.answer('/api/player');
  player.verdictAnswered('b', true);
  await server.answer('/api/player');
  player.previous();
  expect(player.getState()).toMatchObject({ track: { id: 'a' }, hasPrevious: false });
});

test('nor does a read of the library meanwhile change that, and the track does not play before', async () => {
  const player = await server.loaded();
  player.next();
  player.verdictGiven('b');
  player.endAudition(['b'], true);
  void player.readAgain();
  await server.answer('/api/player'); // it has b still
  for (let time = 0; time < 2; time++) {
    player.next();
    expect(player.getState().track?.id).toBe('a');
  }
  player.endAudition(['b'], false);
  player.putBack('b');
  const played = [player.getState().track?.id];
  while (player.getState().hasPrevious) {
    player.previous();
    played.push(player.getState().track?.id);
  }
  expect(played).toEqual(['a', 'a', 'a', 'b', 'a']);
});

test('the only one is not current again before, by a read, and then it is in its old turn', async () => {
  server.has({ tracks: [track('a')] });
  const player = await server.loaded();
  player.verdictGiven('a');
  player.endAudition(['a'], true);
  void player.readAgain();
  await server.answer('/api/player');
  expect(player.getState().track).toBeUndefined();
  player.endAudition(['a'], false);
  player.putBack('a');
  expect(player.getState()).toMatchObject({ track: { id: 'a' }, hasPrevious: false });
});

test.each(['the verdict', 'the press'])(
  'refused both as a verdict and in Library, after a read: %s first',
  async (first) => {
    const player = await server.loaded();
    player.next();
    player.verdictGiven('b');
    player.endAudition(['b'], false);
    void player.readAgain();
    await server.answer('/api/player');
    void player.notForMe('b');
    const isBack = () => {
      player.previous();
      const { track } = player.getState();
      player.next();
      return track?.id === 'b';
    };
    if (first === 'the verdict') player.putBack('b');
    else await server.answer('/api/tracks/b/not-for-me', 500);
    expect(isBack()).toBe(false); // the other one is on its way still
    if (first === 'the verdict') await server.answer('/api/tracks/b/not-for-me', 500);
    else player.putBack('b');
    expect(isBack()).toBe(true);
  },
);

/** It comes within so many tracks. */
function playsSoon(player: Player, id: string) {
  for (let time = 0; time < 4; time++) {
    player.next();
    if (player.getState().track?.id === id) return true;
  }
  return false;
}

test('a verdict that was taken back keeps nothing out of the music', async () => {
  const player = await server.loaded();
  player.endAudition(['b'], true);
  expect(playsSoon(player, 'b')).toBe(false);
  player.endAudition([], false);
  expect(playsSoon(player, 'b')).toBe(true);
});

test.each(['before', 'after'])(
  'nor does one that was given another one elsewhere, as soon as the library is read (the page was left %s the answer)',
  async (left) => {
    const player = await server.loaded();
    player.verdictGiven('b');
    if (left === 'before') player.endAudition(['b'], false);
    player.verdictAnswered('b', true);
    if (left === 'after') player.endAudition(['b'], false);
    expect(playsSoon(player, 'b')).toBe(false);
    await server.answer('/api/player'); // it has b: again, or still
    expect(playsSoon(player, 'b')).toBe(true);
  },
);

test('one that is given again while the library has come back with the track keeps it out of the music', async () => {
  const B = { ...NEW, id: 'b', name: 'B' };
  server.has({ tracks: [track('a')], not_for_me: [B, OLD] });
  const player = await server.loaded();
  player.verdictGiven('b');
  server.has({ tracks: [track('a'), track('b')], not_for_me: [OLD] });
  player.verdictAnswered('b', true); // it was taken back, and the library is being read with it
  player.endAudition(['b'], true);
  player.verdictGiven('b');
  await server.answer('/api/player');
  expect(ids(player)).toEqual(['a', 'b']);
  expect(playsSoon(player, 'b')).toBe(false);
});

test('one that waits for an earlier one of its track keeps it out of the music', async () => {
  const player = await server.loaded();
  player.verdictGiven('b');
  player.endAudition(['b'], false);
  player.verdictAnswered('b', false);
  await server.answer('/api/player');
  expect(playsSoon(player, 'b')).toBe(false);
});

test.each([true, false])(
  'nor does one that was saved, once the track is brought back (in another app: %s)',
  async (isElsewhere) => {
    const player = await server.loaded();
    player.endAudition(['b'], true);
    if (isElsewhere) {
      server.has({ tracks: [track('a')], not_for_me: [{ ...NEW, id: 'b', name: 'B' }, OLD] });
      void player.readAgain();
      await server.answer('/api/player');
      server.has({ tracks: [track('a'), track('b')], not_for_me: [OLD] });
      void player.readAgain();
    } else {
      void player.notForMe('b'); // in Library, before the verdict was saved
      await server.answer('/api/tracks/b/not-for-me');
      void player.bringBack('b');
      await server.answer('/api/tracks/b/not-for-me');
    }
    await server.answer('/api/player');
    expect(playsSoon(player, 'b')).toBe(true);
  },
);
