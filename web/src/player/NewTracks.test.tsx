import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { App } from '../App';
import { session, track } from '../make/fakeServer';
import type { News } from '../session/api';

const SECOND = 1000;

let news: News;
let names: string[];
/** Those of them that are liked, by the Mac app or here. */
let liked: string[];
let isAway: boolean;
/** So long the answer to a read takes, in milliseconds. */
let wait: number;
let reads: number;
/** How many times the news were asked for. */
let asked: number;

/** Listen, with an empty library and a session that makes two tracks. */
beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockReturnValue();
  news = {
    practice: false,
    most: { amount: 5, tracks: 45 },
    release: { unconfirmed: false, asking: false, why: null, should_have_stopped: false },
    session: null,
    new_tracks: 0,
    revision: '',
  };
  makes([track(1), track(2)]);
  names = [];
  liked = [];
  isAway = false;
  wait = 0;
  reads = asked = 0;
  vi.stubGlobal('fetch', (address: string, request?: RequestInit) => {
    if (address === '/api/session') {
      asked++;
      return Promise.resolve(Response.json({ ...news, revision: revision() }));
    }
    if (address === '/api/tracks/one/liked') {
      liked = request?.body === 'true' ? ['one'] : [];
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    reads++;
    const answer = isAway ? new Response(null, { status: 500 }) : Response.json(library());
    if (wait === 0) return Promise.resolve(answer);
    return new Promise((resolve) => setTimeout(resolve, wait, answer));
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
  pulses: {},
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

test('a like of the Mac app shows also when it was taken back and that was read between the news', async () => {
  const like = (pressed: boolean) => screen.queryByRole('button', { name: 'Like', pressed });
  /** Second by second, for what a page asks for has its time then to come. */
  const passSeconds = async (count: number) => {
    for (let i = 0; i < count; i++) await pass(SECOND);
  };
  names = ['one'];
  liked = ['one'];
  await passSeconds(3);
  expect(like(true)).not.toBeNull();
  expect(reads).toBe(2);

  liked = [];
  document.dispatchEvent(new Event('visibilitychange')); // before the next news, which come after 4 seconds
  await pass(0.9 * SECOND);
  expect(like(false)).not.toBeNull();
  expect(reads).toBe(3);

  liked = ['one']; // the library is as it was when the news told of it last
  await passSeconds(5);
  expect(like(true)).not.toBeNull();
  await passSeconds(10);
  expect(reads).toBe(4);
});

test('a like of this page that the Mac app takes back before the next news is gone here too', async () => {
  const like = (pressed: boolean) => screen.queryByRole('button', { name: 'Like', pressed });
  names = ['one'];
  await pass(2 * SECOND);
  expect(reads).toBe(2);

  fireEvent.click(screen.getByRole('button', { name: 'Like' }));
  await pass(0.1 * SECOND);
  expect(liked).toEqual(['one']);
  expect(like(true)).not.toBeNull();
  liked = []; // the library is as it was when this page read it
  await pass(2 * SECOND);
  expect(like(false)).not.toBeNull();
  for (let i = 0; i < 10; i++) await pass(2 * SECOND);
  expect(reads).toBe(3);
});

test('a change of this page is read once, and with each news until that can be done', async () => {
  names = ['one'];
  await pass(2 * SECOND);
  fireEvent.click(screen.getByRole('button', { name: 'Like' }));
  for (let i = 0; i < 10; i++) await pass(2 * SECOND);
  expect(reads).toBe(3);

  isAway = true;
  fireEvent.click(screen.getByRole('button', { name: 'Like' }));
  for (let i = 0; i < 3; i++) await pass(2 * SECOND);
  expect(reads).toBe(6);
  isAway = false;
  for (let i = 0; i < 10; i++) await pass(2 * SECOND);
  expect(reads).toBe(7);
  expect(screen.getByRole('button', { name: 'Like', pressed: false })).toBeDefined();
});

test.each([false, true])(
  'while the answer to a read is on its way no other is asked for, also when it fails: %s',
  async (fails) => {
    names = ['one'];
    wait = 7 * SECOND;
    isAway = fails;
    // It is asked for with the news after 2 seconds, and then come those after 4, 6 and 8.
    for (let i = 0; i < 4; i++) await pass(2 * SECOND);
    expect(reads).toBe(2);
    isAway = false;
    await pass(2 * SECOND);
    expect(reads).toBe(fails ? 3 : 2);
    for (let i = 0; i < 10; i++) await pass(2 * SECOND);
    expect(title()).toBe('one');
    expect(reads).toBe(fails ? 3 : 2);
  },
);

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

test('a page that is seen again asks for the news, and reads the library only when that is another one', async () => {
  asked = 0;
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  document.dispatchEvent(new Event('visibilitychange'));
  await pass(0);
  expect([asked, reads]).toEqual([0, 1]);

  hidden.mockReturnValue(false);
  document.dispatchEvent(new Event('visibilitychange'));
  await pass(0);
  expect([asked, reads]).toEqual([1, 1]);

  names = ['one'];
  document.dispatchEvent(new Event('visibilitychange'));
  await pass(0);
  expect([asked, reads]).toEqual([2, 2]);
  expect(title()).toBe('one');
});
