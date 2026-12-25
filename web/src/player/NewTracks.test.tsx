import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { App } from '../App';
import { session, track } from '../make/fakeServer';
import type { News } from '../session/api';

const SECOND = 1000;

let news: News;
let names: string[];
let reads: number;

/** Listen, with an empty library and a session that makes two tracks. */
beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockReturnValue();
  news = { practice: false, release: { unconfirmed: false, asking: false }, session: null };
  makes([track(1), track(2)]);
  names = [];
  reads = 0;
  vi.stubGlobal('fetch', (address: string) => {
    if (address === '/api/session') return Promise.resolve(Response.json(news));
    reads++;
    return Promise.resolve(Response.json(library()));
  });
  render(
    <MemoryRouter initialEntries={['/listen']}>
      <App />
    </MemoryRouter>,
  );
  await pass(0);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const makes = (tracks: ReturnType<typeof track>[]) => {
  news = { ...news, session: session({ state: 'running', tracks }) };
};
const library = () => ({
  categories: [{ name: 'Electronic', hue: 200 }],
  moods: ['Steady'],
  tracks: names.map((name) => ({
    id: name,
    name,
    category: 'Electronic',
    mood: 'Steady',
    length: 300,
    loudness: null,
    liked: false,
  })),
  not_for_me: [],
  selection: { favourites: false, category: null, mood: null },
  pulse: 'Off',
});
const pass = (time: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(time);
  });
const title = () => screen.getByRole('heading', { level: 1 }).textContent;

test('the library is read again once for each track that the session has made', async () => {
  expect(title()).toBe('No tracks yet');
  makes([track(1, { state: 'copying' }), track(2)]);
  await pass(4 * SECOND);
  expect(reads).toBe(1);

  names = ['one'];
  makes([track(1, { state: 'made', track: 'one' }), track(2, { state: 'making' })]);
  await pass(2 * SECOND);
  expect(title()).toBe('one');
  expect(screen.getByRole('button', { name: 'Everything 1 track' })).toBeDefined();
  expect(screen.getByRole('button', { name: 'Play' })).toBeDefined();
  await pass(10 * SECOND);
  expect(reads).toBe(2);

  names = ['two', 'one'];
  makes(['one', 'two'].map((id, i) => track(i + 1, { state: 'made', track: id })));
  await pass(2 * SECOND);
  expect(screen.getByRole('button', { name: 'Everything 2 tracks' })).toBeDefined();
  news = { ...news, session: null }; // its summary was left
  await pass(10 * SECOND);
  expect(reads).toBe(3);
});

test('the library is read again when the page is seen again, and not when it is hidden', async () => {
  names = ['one'];
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  document.dispatchEvent(new Event('visibilitychange'));
  await pass(0);
  expect(reads).toBe(1);

  hidden.mockReturnValue(false);
  document.dispatchEvent(new Event('visibilitychange'));
  await pass(0);
  expect(reads).toBe(2);
  expect(title()).toBe('one');
});
