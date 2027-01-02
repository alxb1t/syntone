/** Which tracks are loaded, and when: a decoded one is large. What is heard meanwhile is for the tests in Chrome. */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { output, voices } from './fakeSound';
import { fakeTrack as track } from './fakeTrack';
import { HeldServer } from './heldServer';
import { Player } from './player';

vi.mock('./output', () => import('./fakeSound'));
vi.mock('./voice', () => import('./fakeSound'));

let server: HeldServer;
let player: Player;

beforeEach(async () => {
  localStorage.clear();
  vi.spyOn(Math, 'random').mockReturnValue(0);
  server = new HeldServer();
  server.has({ tracks: ['a', 'b', 'c', 'd', 'e'].map((id) => track(id)) });
  player = await server.loaded();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = () => new Promise((resolve) => setTimeout(resolve));
/** Of which the audio is asked for now. */
const asked = () =>
  server.waiting().flatMap((address) => /^\/api\/tracks\/(.+)\/audio$/.exec(address)?.[1] ?? []);
/** All that is asked for comes. Says of which tracks. */
const come = async () => {
  const came: string[] = [];
  await settle();
  while (server.open.length > 0) {
    came.push(...asked());
    for (const address of server.waiting()) await server.answer(address, 200, []);
    await settle();
  }
  return came;
};
const sounding = () => voices.map(({ turn }) => turn.id);
/** It has faded out. */
const isOver = (id: string) => {
  voices.find(({ turn }) => turn.id === id)?.drop();
};

/** The first track fades into the second one at its end. */
const inTheFade = async () => {
  player.play();
  output.runs(true);
  expect(await come()).toEqual(['a', 'b']);
  output.context.currentTime = 298;
};

test('Next in the fade at the end of a track loads what was asked for at once, and the one after it when two are left', async () => {
  await inTheFade();
  player.next();
  await settle();
  expect(player.getState().track?.id).toBe('c');
  expect(asked()).toEqual(['c']);
  expect(await come()).toEqual(['c']);
  expect(sounding()).toEqual(['a', 'b', 'c']);
  isOver('a');
  expect(await come()).toEqual([]);
  isOver('b');
  expect(await come()).toEqual(['d']);
});

test('while three fade into each other, the one that is asked for then waits for the first of them, and is not at fault', async () => {
  await inTheFade();
  player.next();
  await come();
  player.next();
  expect(await come()).toEqual([]);
  expect(player.getState().track?.id).toBe('d');
  isOver('a');
  expect(await come()).toEqual(['d']);
  expect(sounding()).toEqual(['b', 'c', 'd']);
  isOver('b');
  isOver('c');
  expect(await come()).toEqual(['e']);
  expect(player.getState().cannotPlay.size).toBe(0);
  expect(console.error).not.toHaveBeenCalled();
});

test('Next and Previous in that fade: what was called off is not at fault, and comes once there is a place', async () => {
  await inTheFade();
  player.next();
  await settle();
  expect(asked()).toEqual(['c']);
  player.previous();
  await come();
  expect(player.getState().track?.id).toBe('b');
  expect(asked()).toEqual([]);
  isOver('a');
  expect(await come()).toEqual(['c']);
  expect(player.getState().cannotPlay.size).toBe(0);
  expect(console.error).not.toHaveBeenCalled();
});

test('so does Play of another track', async () => {
  await inTheFade();
  player.playTrack('e');
  await settle();
  expect(asked()).toEqual(['e']);
});

test('there is never a fourth: one more Next waits until what was called off is decoded', async () => {
  await inTheFade();
  player.next();
  const decoding = Promise.withResolvers<{ duration: number }>();
  output.context.decodeAudioData = () => decoding.promise;
  await settle();
  await server.answer('/api/tracks/c/audio');
  player.next();
  await settle();
  expect(player.getState().track?.id).toBe('d');
  expect(asked()).toEqual([]);

  await server.answer('/api/tracks/c/beats', 503); // as when it is called off
  await settle();
  expect(asked()).toEqual([]);
  decoding.resolve({ duration: 300 });
  await settle();
  expect(asked()).toEqual(['d']);
});

test('a track whose beats do not come is in memory until its audio is decoded, and the next one waits for that', async () => {
  player.play();
  output.runs(true);
  await settle();
  const a = server.waiting();
  for (const address of a) await server.answer(address, 200, []);
  await settle();
  const decoding = Promise.withResolvers<{ duration: number }>();
  output.context.decodeAudioData = () => decoding.promise;
  await server.answer('/api/tracks/b/audio');
  await server.answer('/api/tracks/b/beats', 503);
  await settle();
  expect(asked()).toEqual([]);

  decoding.resolve({ duration: 300 });
  await settle();
  expect(asked()).toEqual(['c']);
});

test('one whose beats do not come before its audio is not decoded at all', async () => {
  const decode = vi.fn();
  player.play();
  output.context.decodeAudioData = decode;
  await settle();
  await server.answer('/api/tracks/a/beats', 503);
  await server.answer('/api/tracks/a/audio');
  await settle();
  expect(decode).not.toHaveBeenCalled();
  expect(asked()).toEqual(['b']);
});
