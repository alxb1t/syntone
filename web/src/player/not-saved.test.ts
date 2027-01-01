/** What is told of the changes that the server did not take, until something is saved or that was seen. */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { fakeTrack as track } from './fakeTrack';
import { ALL, HeldServer } from './heldServer';
import type { Player } from './player';
import { toldOf } from './told';

const SELECTION = '/api/player/selection';
const CALM = '/api/moods/Calm/pulse';
const LAST = 'The last choice was not saved.';
const CLASSICAL = { ...ALL, category: 'Classical' };
const STEADY = { ...ALL, mood: 'Steady' };

let server: HeldServer;
beforeEach(() => {
  vi.spyOn(Math, 'random').mockReturnValue(0);
  server = new HeldServer();
  server.has({ tracks: [track('a'), track('b', { mood: 'Steady', category: 'Classical' })] });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const told = (player: Player) => toldOf(player.getState());
const selection = (player: Player) => player.getState().library?.selection;

test('a selection that was refused stays on screen, and that is told until a choice is saved', async () => {
  const player = await server.loaded();
  player.choose(CLASSICAL);
  expect(told(player).text).toBe('');
  await server.answer(SELECTION, 500);
  expect(selection(player)).toEqual(CLASSICAL);
  expect(told(player)).toEqual({ text: LAST, isForOK: true });

  player.choose(STEADY);
  expect(told(player).text).toBe(LAST);
  await server.answer(SELECTION);
  expect(told(player)).toEqual({ text: '', isForOK: false });
});

test('a pulse that was refused goes back, and that is told until a choice is saved', async () => {
  server.has({ tracks: [track('a')] });
  const player = await server.loaded();
  player.setPulse('High');
  await server.answer(CALM, 500);
  expect(player.getState().pulse).toBe('Low');
  expect(told(player).text).toBe(LAST);
  player.setPulse('Off');
  await server.answer(CALM);
  expect(told(player).text).toBe('');

  player.setPulse('High');
  await server.answer(CALM, 500);
  player.choose(CLASSICAL); // the other kind of a choice
  await server.answer(SELECTION);
  expect(told(player).text).toBe('');
});

test('a choice that was made before that was told does not take it away, though it is saved after it', async () => {
  const player = await server.loaded();
  player.setPulse('High');
  player.choose(CLASSICAL);
  player.setPulse('Off'); // of Steady
  await server.answer(SELECTION, 500);
  expect(told(player).text).toBe(LAST);
  await server.answer(CALM);
  expect(told(player).text).toBe(LAST);
  await server.answer('/api/moods/Steady/pulse');
  expect(told(player).text).toBe(LAST);

  player.choose(CLASSICAL); // the same once more
  await server.answer(SELECTION);
  expect(told(player).text).toBe('');
});

test('nor does one of the same mood that had to wait for the one before it', async () => {
  const player = await server.loaded();
  player.setPulse('High');
  player.setPulse('Off');
  player.choose(CLASSICAL);
  await server.answer(SELECTION, 500);
  await server.answer(CALM);
  await server.answer(CALM);
  expect(told(player).text).toBe(LAST);
  player.choose(ALL);
  await server.answer(SELECTION);
  expect(told(player).text).toBe('');
});

test('of a selection that another one has replaced it is of no matter', async () => {
  const player = await server.loaded();
  player.choose(CLASSICAL);
  player.choose(STEADY);
  await server.answer(SELECTION, 500);
  expect(told(player).text).toBe('');
  expect(server.open).toMatchObject([{ sent: STEADY }]);
  await server.answer(SELECTION);
  expect(told(player).text).toBe('');
});

test('the same selection chosen again is saved again once it was refused, and only then', async () => {
  const player = await server.loaded();
  player.choose(CLASSICAL);
  const current = player.getState().track;
  player.choose(CLASSICAL); // on its way
  await server.answer(SELECTION, 500);
  expect(server.open).toEqual([]);
  player.choose(CLASSICAL);
  expect(player.getState().track).toBe(current);
  expect(server.open).toMatchObject([{ address: SELECTION, sent: CLASSICAL }]);
  await server.answer(SELECTION);
  expect(told(player).text).toBe('');
  player.choose(CLASSICAL);
  expect(server.open).toEqual([]);
});

test('a track is named also while it is not for me, and all goes once it was seen', async () => {
  const player = await server.loaded();
  player.setLiked('b', true);
  await server.answer('/api/tracks/b/liked', 500);
  player.setCategory('a', 'Classical');
  void player.notForMe('a');
  await server.answer('/api/tracks/a/not-for-me');
  await server.answer('/api/tracks/a/category', 500);
  player.choose(STEADY);
  await server.answer(SELECTION, 500);
  const text = `${LAST} B and another track were not saved.`;
  expect(told(player)).toEqual({ text, isForOK: true });

  player.noticeSeen();
  expect(told(player)).toEqual({ text: '', isForOK: false });
  expect(player.getState().notSaved.size).toBe(0);
});
