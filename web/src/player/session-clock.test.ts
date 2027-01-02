/** What the player does as time goes by. What is heard meanwhile is for the tests in Chrome. */

import { afterEach, beforeEach, expect, type Mock, test, vi } from 'vitest';

import { output } from './fakeSound';
import { fakeTrack as track } from './fakeTrack';
import { HeldServer } from './heldServer';
import { Player } from './player';

vi.mock('./output', () => import('./fakeSound'));
vi.mock('./voice', () => import('./fakeSound'));

const SECOND = 1000;
const MINUTE = 60 * SECOND;

let server: HeldServer;
/** What was kept, all of it. */
let writes: Mock<Storage['setItem']>['mock'];
let leave: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  vi.spyOn(Math, 'random').mockReturnValue(0);
  server = new HeldServer();
  server.has({ tracks: [track('a'), track('b')] });
  writes = vi.spyOn(Storage.prototype, 'setItem').mock;
});

afterEach(() => {
  leave();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const answer = async (address: string, body?: unknown) => {
  const isDone = server.answer(address, 200, body);
  await vi.advanceTimersByTimeAsync(0);
  await isDone;
};

const opened = async () => {
  const player = new Player();
  void player.load();
  leave = player.startClock();
  await answer('/api/player');
  return player;
};

const pressPlay = async (player: Player) => {
  player.play();
  output.runs(true);
  while (server.open.length > 0) await answer(server.waiting()[0] ?? '', []);
};

/** So many seconds of sound. */
const sounds = async (seconds: number) => {
  const { context } = output;
  const until = context.currentTime + seconds;
  while (context.currentTime < until) {
    context.currentTime += 0.125;
    await vi.advanceTimersByTimeAsync(125);
  }
};
const pressPause = (player: Player) => {
  player.pause();
  output.runs(false);
};

/** How often the sitting was kept. */
const times = () => writes.calls.filter(([name]) => name === 'syntone.sitting').length;
const kept = () => {
  const { played } = JSON.parse(localStorage.getItem('syntone.sitting') ?? '{}') as {
    played?: number;
  };
  return played;
};

test('while it only plays, the state is told to nobody, and the time once for each second', async () => {
  const player = await opened();
  await pressPlay(player);
  await sounds(2);
  let told = 0;
  const seen: [number, number][] = [];
  player.subscribe(() => told++);
  player.subscribeToTime(() => seen.push([player.getPlayed(), player.getPlace()]));
  const [played, place] = [player.getPlayed(), player.getPlace()];
  await sounds(10);
  expect(told).toBe(0);
  // The clock and the place count the same sound here, so their seconds end together.
  expect(seen).toEqual(Array.from({ length: 10 }, (_, i) => [played + i + 1, place + i + 1]));
});

test('another place is told at once, also while it is paused', async () => {
  const player = await opened();
  const places: number[] = [];
  player.subscribeToTime(() => places.push(player.getPlace()));
  player.seek(130);
  expect(places).toEqual([130]);
  await pressPlay(player);
  player.seek(40);
  expect(places.at(-1)).toBe(40);
  player.next();
  expect(places.at(-1)).toBe(0);
});

test('the sitting is kept every few seconds, and at Pause all of it', async () => {
  const player = await opened();
  await pressPlay(player);
  await sounds(21);
  expect(times()).toBeGreaterThanOrEqual(3);
  expect(times()).toBeLessThanOrEqual(5);
  expect(21 - Number(kept())).toBeLessThan(6);
  pressPause(player);
  expect(kept()).toBeCloseTo(21 - 0.1); // it began 0.1 s after the press
});

test('it is kept when the page goes, but by a page that has counted nothing since, not over another one', async () => {
  const player = await opened();
  const goes = () => window.dispatchEvent(new Event('pagehide'));
  goes();
  expect(times()).toBe(0);
  await pressPlay(player);
  await sounds(2);
  output.context.currentTime += 0.1; // since it was counted last
  goes();
  expect(kept()).toBeCloseTo(2);

  pressPause(player);
  const others = JSON.stringify({ played: 500, last: Date.now() });
  localStorage.setItem('syntone.sitting', others);
  const before = times();
  goes();
  await vi.advanceTimersByTimeAsync(40 * MINUTE);
  goes();
  expect(times()).toBe(before);
  expect(kept()).toBe(500);
});

test('no timer runs while nothing plays, but those for a long pause and for the end of a sitting', async () => {
  const player = await opened();
  expect(vi.getTimerCount()).toBe(0);
  await pressPlay(player);
  await sounds(5);
  player.next();
  expect(vi.getTimerCount()).toBe(1);
  pressPause(player);
  expect(vi.getTimerCount()).toBe(2);
  await vi.advanceTimersByTimeAsync(5 * MINUTE);
  expect(vi.getTimerCount()).toBe(1);

  const seen: number[] = [];
  player.subscribeToTime(() => seen.push(player.getPlayed()));
  await vi.advanceTimersByTimeAsync(25 * MINUTE - 1);
  expect(seen).toEqual([]);
  expect(player.getState().hasPrevious).toBe(true);
  await vi.advanceTimersByTimeAsync(1);
  expect(seen).toEqual([0]);
  expect(player.getState().hasPrevious).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

test('a sitting that was kept ends in a page that never plays, also when the computer sleeps meanwhile', async () => {
  localStorage.setItem('syntone.sitting', JSON.stringify({ played: 500, last: Date.now() }));
  const player = await opened();
  expect(player.getPlayed()).toBe(500);
  await vi.advanceTimersByTimeAsync(5 * MINUTE);
  vi.setSystemTime(Date.now() + 60 * MINUTE); // no timer goes on while it sleeps
  expect(player.getPlayed()).toBe(500);
  await vi.advanceTimersByTimeAsync(MINUTE);
  expect(player.getPlayed()).toBe(0);
});
