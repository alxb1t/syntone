/** After a long pause no track is in memory, and Play goes on all the same. What is heard is for the tests in Chrome. */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { output } from './fakeSound';
import { fakeTrack as track } from './fakeTrack';
import type { Guest } from './guest';
import { HeldServer } from './heldServer';
import type { Turn } from './order';
import { Player } from './player';

vi.mock('./output', () => import('./fakeSound'));
vi.mock('./voice', () => import('./fakeSound'));

const MINUTE = 60_000;

let server: HeldServer;

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  vi.spyOn(Math, 'random').mockReturnValue(0);
  server = new HeldServer();
  server.has({ tracks: [track('a'), track('b'), track('c')] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const pass = (time: number) => vi.advanceTimersByTimeAsync(time);
/** The tracks that are asked for, each answered. */
const load = async () => {
  const asked: string[] = [];
  await pass(0);
  while (server.open.length > 0) {
    const [address = ''] = server.waiting();
    const isDone = server.answer(address, 200, []);
    await pass(0);
    await isDone;
    const [, id] = /^\/api\/tracks\/(.+)\/audio$/.exec(address) ?? [];
    if (id) asked.push(id);
  }
  return asked;
};

const opened = async () => {
  const player = new Player();
  void player.load();
  await load();
  return player;
};
const pressPlay = (player: Player) => {
  player.play();
  output.runs(true);
  return load();
};
const pressPause = (player: Player) => {
  player.pause();
  output.runs(false);
};
const place = (player: Player) => [player.getState().track?.id, player.getPlace()];

test('after 5 minutes of pause Play loads the track again, and it goes on where it was', async () => {
  const player = await opened();
  expect(await pressPlay(player)).toEqual(['a', 'b']);
  player.next();
  await load();
  output.context.currentTime += 42.1; // it began 0.1 s after the press
  pressPause(player);
  expect(place(player)).toEqual(['b', 42]);
  await pass(5 * MINUTE);
  expect(place(player)).toEqual(['b', 42]);

  player.play();
  output.runs(true);
  output.context.currentTime += 2; // until it is there
  expect(place(player)).toEqual(['b', 42]);
  expect(await load()).toEqual(['b', 'c']);
  expect(place(player)).toEqual(['b', 42]);
  output.context.currentTime += 10.1;
  await pass(1000);
  expect(place(player)).toEqual(['b', 52]);
  player.previous();
  expect(place(player)).toEqual(['a', 0]);
});

test('after a shorter one they are all still there', async () => {
  const player = await opened();
  await pressPlay(player);
  pressPause(player);
  await pass(5 * MINUTE - 1);
  expect(await pressPlay(player)).toEqual([]);
});

test('a track that plays stays, however late the end of a pause before it is told', async () => {
  const player = await opened();
  await pressPlay(player);
  pressPause(player);
  await pass(4 * MINUTE);
  player.play();
  await pass(MINUTE); // and the browser has not said yet that the sound goes on
  expect(await pressPlay(player)).toEqual([]);
  await pass(10 * MINUTE);
  player.seek(10);
  expect(await load()).toEqual([]);
});

test('once they are let go of, nothing is loaded before the next press of Play', async () => {
  const player = await opened();
  await pressPlay(player);
  pressPause(player);
  await pass(5 * MINUTE);
  player.setLiked('a', true);
  void player.readAgain();
  expect(await load()).toEqual([]);
  expect(place(player)).toEqual(['a', 0]);
  player.next();
  expect(await load()).toEqual([]);
  expect(place(player)).toEqual(['b', 0]);
  expect(await pressPlay(player)).toEqual(['b', 'c']);

  // And so after each long pause.
  pressPause(player);
  await pass(5 * MINUTE);
  expect(await pressPlay(player)).toEqual(['b', 'c']);
});

test('an audition rests too, at its own place, and the music keeps its own', async () => {
  const player = await opened();
  await pressPlay(player);
  output.context.currentTime += 30.1;
  const turn: Turn = { id: 'c', from: 45 };
  const guest: Guest = {
    current: turn,
    hasPrevious: false,
    next: () => undefined,
    forward: () => undefined,
    passOver: () => undefined,
    track: () => undefined,
    toNext: () => undefined,
    toPrevious: () => undefined,
    seek: () => undefined,
  };
  player.audition(guest, () => undefined);
  await load();
  output.context.currentTime += 10.1;
  pressPause(player);
  await pass(5 * MINUTE);
  expect(place(player)).toEqual(['c', 55]);
  expect(await pressPlay(player)).toEqual(['c']);
  expect(place(player)).toEqual(['c', 55]);

  player.endAudition([], true);
  expect(place(player)).toEqual(['a', 30]);
  await load();
  expect(place(player)).toEqual(['a', 30]);
});
