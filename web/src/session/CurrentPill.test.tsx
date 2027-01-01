import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test } from 'vitest';

import { session, track } from '../make/fakeServer';
import type { News, Session } from './api';
import { CurrentPill } from './CurrentPill';
import { SessionContext } from './useSession';

afterEach(cleanup);

const NEWS: News = {
  practice: false,
  most: { amount: 5, tracks: 45 },
  release: { unconfirmed: false, asking: false, why: null, should_have_stopped: false },
  session: null,
  new_tracks: 0,
  revision: '',
};
const nothing = () => undefined;

function said(news: News) {
  const { release } = news;
  const value = { news, release, trouble: null, tell: nothing, read: () => Promise.resolve() };
  render(
    <MemoryRouter>
      <SessionContext value={value}>
        <CurrentPill />
      </SessionContext>
    </MemoryRouter>,
  );
  return screen.getByRole('link').textContent.replaceAll(/\s+/g, ' ').trim();
}

const released = (changes: Partial<Session>) =>
  session({
    state: 'released',
    maybe_rented: true,
    price: 0.19,
    cost: 0.0348,
    ending: 'done',
    over: true,
    ...changes,
  });
const MADE = [track(1, { state: 'made' }), track(2, { state: 'made' })];
const NONE_MADE = [track(1, { state: 'failed' }), track(2, { state: 'not made' })];
const RELEASED = 'GPU released $0.04 spent';
const IDLE = 'GPU idle nothing rented';

test.each<[string, string, Partial<Session>, number]>([
  [
    'while tracks are still measured',
    RELEASED,
    { over: false, tracks: [track(1, { state: 'measuring' })] },
    0,
  ],
  ['while its tracks are new', RELEASED, { tracks: MADE }, 2],
  ['also once its summary was left', RELEASED, { tracks: MADE, seen: true }, 1],
  ['when every track was judged', IDLE, { tracks: MADE, seen: true }, 0],
  ['when they were judged elsewhere, and its summary stands', IDLE, { tracks: MADE }, 0],
  ['when it made nothing, until its summary was left', RELEASED, { tracks: NONE_MADE }, 0],
  ['when it made nothing, and its summary was left', IDLE, { tracks: NONE_MADE, seen: true }, 0],
  ['when it made nothing, and others are new', RELEASED, { tracks: NONE_MADE, seen: true }, 3],
  [
    'when it failed before anything was rented, and others are new',
    IDLE,
    { ending: 'failed', maybe_rented: false, tracks: NONE_MADE },
    3,
  ],
])('after the release, %s: %s', (_, words, changes, new_tracks) => {
  expect(said({ ...NEWS, session: released(changes), new_tracks })).toBe(words);
});

test('new tracks without a session leave it idle', () => {
  expect(said({ ...NEWS, new_tracks: 3 })).toBe(IDLE);
});

test('a session that runs says so, whatever is new', () => {
  const runs = session({ state: 'running', maybe_rented: true, clock: 374, cost: 0.02 });
  expect(said({ ...NEWS, session: runs, new_tracks: 3 })).toBe('GPU running 6:14 · $0.02 of $0.25');
});

test('a release that is not confirmed goes before all of that', () => {
  const release = { ...NEWS.release, unconfirmed: true };
  const judged = released({ tracks: MADE, seen: true });
  expect(said({ ...NEWS, release, session: judged })).toBe('Release not confirmed');
});
