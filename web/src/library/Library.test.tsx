import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { QuestionProvider } from '../parts';
import { fakeTrack } from '../player/fakeTrack';
import { HeldServer } from '../player/heldServer';
import type { Player } from '../player/player';
import { PlayerProvider, useThePlayer } from '../player/PlayerProvider';
import { Library } from './Library';
import { ViewProvider } from './ViewProvider';

/** The days of the rows that were drawn, each with its own: a row asks for it at each draw. */
const drawn = vi.hoisted(() => [] as string[]);
vi.mock('../session/words', async (original) => {
  const words = await original<typeof import('../session/words')>();
  const day = (time: string) => {
    drawn.push(time.slice(0, 10));
    return words.day(time);
  };
  return { ...words, day };
});

vi.mock('../player/output', () => import('../player/fakeSound'));
vi.mock('../player/voice', () => import('../player/fakeSound'));

const DAYS = { a: '2026-12-03', b: '2026-12-02', c: '2026-12-01' };
const track = (id: keyof typeof DAYS, changes = {}) =>
  fakeTrack(id, { made_at: `${DAYS[id]}T12:00:00Z`, ...changes });
const TRACKS = [track('a'), track('b'), track('c')];

let server: HeldServer;
let player: Player;

beforeEach(async () => {
  server = new HeldServer();
  server.has({ tracks: TRACKS });
  const Keep = () => {
    player = useThePlayer();
    return null;
  };
  render(
    <PlayerProvider>
      <QuestionProvider>
        <ViewProvider>
          <Keep />
          <Library />
        </ViewProvider>
      </QuestionProvider>
    </PlayerProvider>,
  );
  await answer('/api/player');
  drawn.length = 0;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const answer = (address: string) => act(() => server.answer(address));

test('a like, and the read that follows it, draw the row of that track and no other', async () => {
  act(() => {
    screen.getByRole('button', { name: 'Like B' }).click();
  });
  await answer('/api/tracks/b/liked');
  server.has({ tracks: [track('a'), track('b', { liked: true, heard: true }), track('c')] });
  act(() => void player.readAgain());
  await answer('/api/player');
  expect(new Set(drawn)).toEqual(new Set([DAYS.b]));
});

test('a read that says nothing new draws no row, and one draws what another app has changed', async () => {
  act(() => void player.readAgain());
  await answer('/api/player');
  expect(drawn).toEqual([]);

  server.has({ tracks: [track('a'), track('b'), track('c', { name: 'Glass' })] });
  act(() => void player.readAgain());
  await answer('/api/player');
  expect(drawn).toEqual([DAYS.c]);
  expect(screen.getByRole('button', { name: 'Like Glass' })).toBeDefined();
});

test('a press in the player draws no row', () => {
  act(() => {
    player.setPulse('High');
    player.setVolume(40);
    player.play();
  });
  act(() => {
    player.pause();
  });
  expect(drawn).toEqual([]);
});
