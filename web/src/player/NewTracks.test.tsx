import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { App } from '../App';
import { session, track } from '../make/fakeServer';
import type { News } from '../session/api';

const SECOND = 1000;

let news: News;
let names: string[];
/** Those of them that the Mac app has liked. */
let liked: string[];
let isAway: boolean;
let reads: number;

/** Listen, with an empty library and a session that makes two tracks. */
beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockReturnValue();
  news = {
    practice: false,
    release: { unconfirmed: false, asking: false },
    session: null,
    new_tracks: 0,
    revision: '',
  };
  makes([track(1), track(2)]);
  names = [];
  liked = [];
  isAway = false;
  reads = 0;
  vi.stubGlobal('fetch', (address: string) => {
    if (address === '/api/session') {
      return Promise.resolve(Response.json({ ...news, revision: revision() }));
    }
    reads++;
    if (isAway) return Promise.resolve(new Response(null, { status: 500 }));
    return Promise.resolve(Response.json(library()));
  });
  open();
  await pass(0);
});

const open = () =>
  render(
    <MemoryRouter initialEntries={['/listen']}>
      <App />
    </MemoryRouter>,
  );

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const makes = (tracks: ReturnType<typeof track>[]) => {
  news = { ...news, session: session({ state: 'running', tracks }) };
};
/** Another one whenever the library is. */
const revision = () => `${names.join()} ${liked.join()}`;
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
    liked: liked.includes(name),
  })),
  not_for_me: [],
  selection: { favourites: false, category: null, mood: null },
  pulse: 'Off',
  revision: revision(),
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
  if (news.session) news.session.seen = true; // its summary was left
  await pass(10 * SECOND);
  expect(reads).toBe(3);
});

test('a session of long ago is no reason to read the library again', async () => {
  cleanup();
  reads = 0;
  makes([track(1, { state: 'made', track: 'one' })]);
  if (news.session) Object.assign(news.session, { state: 'released', over: true, seen: true });
  open();
  await pass(10 * SECOND);
  expect(reads).toBe(1);

  names = ['two'];
  makes([track(1, { state: 'made', track: 'two' })]); // the next one has begun
  await pass(2 * SECOND);
  expect(reads).toBe(2);
});

test('the last track of a session is there also when its summary was left at once, elsewhere', async () => {
  names = ['one'];
  makes([track(1, { state: 'made', track: 'one' }), track(2, { state: 'measuring' })]);
  await pass(2 * SECOND);
  expect(reads).toBe(2);
  names = ['two', 'one'];
  makes(['one', 'two'].map((id, i) => track(i + 1, { state: 'made', track: id })));
  if (news.session) Object.assign(news.session, { state: 'released', over: true, seen: true });
  await pass(2 * SECOND);
  expect(reads).toBe(3);
});

test('what the Mac app has changed is there within 5 seconds, with one read for it', async () => {
  names = ['one'];
  await pass(5 * SECOND);
  expect(title()).toBe('one');
  expect(screen.getByRole('button', { name: 'Like', pressed: false })).toBeDefined();
  expect(reads).toBe(2);

  liked = ['one'];
  await pass(5 * SECOND);
  expect(screen.getByRole('button', { name: 'Like', pressed: true })).toBeDefined();
  expect(reads).toBe(3);
  for (let i = 0; i < 30; i++) await pass(2 * SECOND);
  expect(reads).toBe(3);
});

test('a change that could not be read is read as soon as that can be', async () => {
  names = ['one'];
  isAway = true;
  for (let i = 0; i < 3; i++) await pass(2 * SECOND);
  expect(reads).toBe(4); // with each news, and not more often
  expect(title()).toBe('No tracks yet');
  isAway = false;
  await pass(2 * SECOND);
  expect(title()).toBe('one');
  await pass(10 * SECOND);
  expect(reads).toBe(5);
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
