import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { fakeTrack as track } from './fakeTrack';
import { HeldServer } from './heldServer';
import type { Player } from './player';

/** What the player saves the strength of the mood Calm to. */
const CALM = '/api/moods/Calm/pulse';

let server: HeldServer;
beforeEach(() => {
  server = new HeldServer();
  server.has({
    tracks: [track('calm', { mood: 'Calm' }), track('steady', { mood: 'Steady' })],
    selection: { favourites: false, category: null, mood: 'Calm' },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const shown = (player: Player) => {
  const { track: current, pulse } = player.getState();
  return [current?.id, pulse];
};
const choose = (player: Player, mood: string) => {
  player.choose({ favourites: false, category: null, mood });
};

test('the mood of the track says how strong it pulses', async () => {
  const player = await server.loaded();
  expect(shown(player)).toEqual(['calm', 'Low']);

  choose(player, 'Steady');
  expect(shown(player)).toEqual(['steady', 'Medium']);
});

test('another strength is saved for the mood, and the other moods keep theirs', async () => {
  const player = await server.loaded();
  player.setPulse('High');
  expect(shown(player)).toEqual(['calm', 'High']);
  expect(server.open).toMatchObject([{ address: CALM, method: 'PUT', sent: 'High' }]);

  choose(player, 'Steady');
  expect(shown(player)).toEqual(['steady', 'Medium']);
  choose(player, 'Calm');
  expect(shown(player)).toEqual(['calm', 'High']);
});

test('a track whose mood is put right pulses as that one', async () => {
  const player = await server.loaded();
  player.setMood('calm', 'Steady');
  expect(shown(player)).toEqual(['calm', 'Medium']);
});

test('what the other app has set counts here, but not over what is still being saved', async () => {
  const player = await server.loaded();
  player.setPulse('High');
  server.has({ pulses: { Calm: 'Off', Steady: 'Off' } });
  void player.readAgain();
  await server.answer('/api/player');
  expect(shown(player)).toEqual(['calm', 'High']);
  expect(player.getState().library?.pulses).toEqual({ Calm: 'High', Steady: 'Off' });

  await server.answer(CALM);
  void player.readAgain();
  await server.answer('/api/player');
  expect(shown(player)).toEqual(['calm', 'Off']);
});

test('a strength that could not be saved goes back to the one that the server has', async () => {
  const player = await server.loaded();
  player.setPulse('High');
  await server.answer(CALM, 500);
  expect(shown(player)).toEqual(['calm', 'Low']);
});

test('without a track there is no mood to set the strength of', async () => {
  server.has({ tracks: [] });
  const player = await server.loaded();
  player.setPulse('High');
  expect(server.open).toEqual([]);
});
