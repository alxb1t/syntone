/** Another place in the track, while nothing sounds. What is heard is for the tests in Chrome. */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { fakeTrack as track } from './fakeTrack';
import { HeldServer } from './heldServer';

let server: HeldServer;
beforeEach(() => {
  vi.spyOn(Math, 'random').mockReturnValue(0);
  server = new HeldServer();
  server.has({ tracks: [track('a'), track('b')] });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('sought while paused, the same track is at that place, and stays paused', async () => {
  const player = await server.loaded();
  expect(player.getPlace()).toBe(0);
  player.seek(130);
  expect(player.getPlace()).toBe(130);
  expect(player.getState()).toMatchObject({ playing: false, track: { id: 'a' } });
  player.seek(12.7);
  expect(player.getPlace()).toBe(12);
});

test('the next track begins at its start, and so does the one that was sought when it comes again', async () => {
  const player = await server.loaded();
  player.seek(130);
  player.next();
  expect(player.getState().track?.id).toBe('b');
  expect(player.getPlace()).toBe(0);
  player.seek(40);
  player.previous();
  expect(player.getState().track?.id).toBe('a');
  expect(player.getPlace()).toBe(0);
});

test('without a track there is nothing to seek in', async () => {
  server.has({ tracks: [] });
  const player = await server.loaded();
  player.seek(10);
  expect(player.getPlace()).toBe(0);
});
