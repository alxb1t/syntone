/** The library beside an audition, which may have a track that the library does not have here, and may come before it. */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { output, voices } from './fakeSound';
import { fakeTrack as track } from './fakeTrack';
import type { Guest } from './guest';
import { HeldServer } from './heldServer';
import { Player } from './player';

vi.mock('./output', () => import('./fakeSound'));
vi.mock('./voice', () => import('./fakeSound'));

let server: HeldServer;
beforeEach(() => {
  localStorage.clear();
  vi.spyOn(Math, 'random').mockReturnValue(0);
  server = new HeldServer();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** An audition of one track, which has just landed. */
function guestOf(id: string): Guest {
  const turn = { id };
  return {
    current: turn,
    hasPrevious: false,
    next: () => undefined,
    forward: () => undefined,
    passOver: () => undefined,
    track: (other) => (other === id ? track(id) : undefined),
    toNext: () => undefined,
    toPrevious: () => undefined,
    seek: () => undefined,
  };
}

const auditioning = async () => {
  const player = await server.loaded();
  player.audition(guestOf('new'), () => undefined);
  expect(player.getState()).toMatchObject({ track: { id: 'new' }, isAudition: true });
  return player;
};
const settle = () => new Promise((resolve) => setTimeout(resolve));
/** All that is asked for of the tracks comes. */
const come = async () => {
  await settle();
  for (;;) {
    const address = server.waiting().find((address) => /\/(audio|beats)$/.test(address));
    if (!address) return;
    await server.answer(address, 200, []);
  }
};

test('a like of a track that the library does not have shows at once, and goes back when it is refused', async () => {
  const player = await auditioning();
  const liked = () => player.getState().track?.liked;
  player.setLiked('new', true);
  expect(liked()).toBe(true);
  expect(player.getState().library?.tracks.map(({ id }) => id)).toEqual(['a']);
  server.has({ tracks: [track('new'), track('a')] });
  void player.readAgain();
  await server.answer('/api/player');
  expect(player.getState().library?.tracks[0]).toMatchObject({ id: 'new', liked: true });
  await server.answer('/api/tracks/new/liked', 500);
  expect(liked()).toBe(false);
  expect([...player.getState().notSaved]).toEqual(['new']);
});

test('its name too, once that is saved', async () => {
  const player = await auditioning();
  const renamed = player.rename('new', 'Rain');
  await server.answer('/api/tracks/new/name', 200, 'Rain');
  expect(await renamed).toBe(true);
  expect(player.getState().track?.name).toBe('Rain');
});

test.each([200, 500])(
  'not for me, it is in the list at the press, and there it stays only once it is saved: %i',
  async (status) => {
    const player = await auditioning();
    const listed = () => player.getState().library?.not_for_me.map(({ id }) => id);
    void player.notForMe('new');
    expect(listed()).toEqual(['new']);
    await server.answer('/api/tracks/new/not-for-me', status);
    expect(listed()).toEqual(status === 200 ? ['new'] : []);
    expect(player.getState().library?.tracks.map(({ id }) => id)).toEqual(['a']);
    expect(player.getState()).toMatchObject({ track: { id: 'new' }, isAudition: true });
    expect(player.getState().notSaved.size).toBe(0);
  },
);

test.each([true, false])(
  'a library that comes only now shows its track, and loads none before Play (the audition goes on: %s)',
  async (isOn) => {
    const player = new Player();
    void player.load();
    player.audition(guestOf('new'), () => undefined);
    output.runs(true);
    await come();
    expect(voices.map(({ turn }) => turn.id)).toEqual(['new']);
    if (!isOn) {
      player.pause();
      output.runs(false);
      player.endAudition([], false);
    }
    await server.answer('/api/player');
    await settle();
    expect(player.getState().track?.id).toBe(isOn ? 'new' : 'a');
    expect(server.waiting()).toEqual([]);
    if (isOn) player.endAudition([], false);
    expect(player.getState()).toMatchObject({ track: { id: 'a' }, playing: false });
    player.play();
    await settle();
    expect(server.waiting()).toContain('/api/tracks/a/audio');
  },
);
