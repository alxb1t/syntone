import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { App } from '../App';

const SECOND = 1000;
const LIBRARY = {
  categories: [],
  moods: [],
  tracks: [],
  selection: { favourites: false, category: null, mood: null },
  pulse: 'Off',
};

/** How many times for the library. */
let asked: number;
let isThere: boolean;

/** Listen, with a server that is away. */
beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockReturnValue();
  asked = 0;
  isThere = false;
  vi.stubGlobal('fetch', (address: string) => {
    if (address !== '/api/player') return new Promise(() => undefined);
    asked++;
    return Promise.resolve(isThere ? Response.json(LIBRARY) : new Response(null, { status: 500 }));
  });
  render(
    <MemoryRouter initialEntries={['/listen']}>
      <App />
    </MemoryRouter>,
  );
  await wait(0);
});

afterEach(async () => {
  isThere = true;
  await wait(60 * SECOND); // so that nothing goes on after the test
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const wait = (time: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(time);
  });
const word = () => screen.queryByText(/cannot be read/);

test('the library is asked for again, more and more slowly, until it is there', async () => {
  expect(asked).toBe(1);
  expect(word()).toBeTruthy();
  let all = 1;
  for (const seconds of [1, 2, 4, 8, 16, 30, 30]) {
    await wait(seconds * SECOND - 1);
    expect(asked).toBe(all);
    await wait(1);
    expect(asked).toBe(++all);
  }

  isThere = true;
  await wait(30 * SECOND);
  expect(word()).toBeNull();
  expect(screen.getByRole('heading').textContent).toBe('No tracks yet');
  await wait(60 * SECOND);
  expect(asked).toBe(all + 1);
});

test.each([
  ['comes online again', () => window.dispatchEvent(new Event('online'))],
  ['is seen again', () => document.dispatchEvent(new Event('visibilitychange'))],
])('it is asked for at once when the page %s', async (_, happens) => {
  await wait(31 * SECOND); // from here on it waits 30 s
  const before = asked;
  happens();
  await wait(0);
  expect(asked).toBe(before + 1);
  // What it waited for before is called off.
  await wait(29 * SECOND);
  expect(asked).toBe(before + 1);
});

test('it is not asked for at once when the page is hidden', async () => {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  document.dispatchEvent(new Event('visibilitychange'));
  await wait(0);
  expect(asked).toBe(1);
});
