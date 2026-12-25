import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Verdict } from './audition';
import { track } from './fakeTracks';
import { Judging } from './judging';

const pass = (time = 0) => vi.advanceTimersByTimeAsync(time);

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockReturnValue();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A server with three new tracks, whose saves end when the test says so. The page is open. */
async function open() {
  const has = new Map<string, Verdict>([
    ['a', 'new'],
    ['b', 'new'],
    ['c', 'new'],
  ]);
  const server = { has, isAway: false, asked: [] as string[][] };
  const sent: [string, Verdict][] = [];
  const ends: ((ok?: boolean) => Promise<void>)[] = [];
  const onSaved = vi.fn();
  const judging = new Judging(
    {
      read: (shown) => {
        server.asked.push(shown);
        if (server.isAway) return Promise.reject(new Error('no server'));
        const tracks = [...has].map(([id, verdict]) => track(id, verdict));
        return Promise.resolve({
          tracks: tracks.filter(({ id, verdict }) => verdict === 'new' || shown.includes(id)),
          session: null,
        });
      },
      save: (id, verdict) =>
        new Promise<void>((resolve, reject) => {
          sent.push([id, verdict]);
          ends.push(async (ok = true) => {
            if (ok) {
              has.set(id, verdict);
              resolve();
            } else reject(new Error('no server'));
            await pass();
          });
        }),
    },
    onSaved,
  );
  judging.open();
  await pass();
  return { judging, server, sent, ends, onSaved };
}

/** What the cards say, and which is the current one. */
function shown(judging: Judging) {
  const { tracks, current } = judging.getState().audition;
  return [...tracks.map(({ id, verdict }) => `${id} ${verdict}`), current];
}

test('the page has nothing until the server has answered', async () => {
  const { judging } = await open();
  expect(judging.getState().isThere).toBe(true);
  expect(shown(judging)).toEqual(['a new', 'b new', 'c new', 'a']);

  judging.close();
  judging.open();
  expect(judging.getState().isThere).toBe(false);
  await pass();
  expect(judging.getState().isThere).toBe(true);
});

test('a verdict is on screen at once, and the player hears of it once it is saved', async () => {
  const { judging, sent, ends, onSaved } = await open();

  judging.judge('liked');
  expect(shown(judging)).toEqual(['a liked', 'b new', 'c new', 'b']);
  expect(sent).toEqual([['a', 'liked']]);
  expect(onSaved).not.toHaveBeenCalled();

  await ends[0]?.();
  expect(onSaved).toHaveBeenCalledOnce();
  expect(shown(judging)).toEqual(['a liked', 'b new', 'c new', 'b']);
});

test('saves go one after another, in the order of the presses', async () => {
  const { judging, server, sent, ends } = await open();
  judging.judge('not for me');
  judging.judge('kept');
  judging.takeBack();
  judging.takeBack();

  for (let time = 0; time < 4; time++) {
    expect(sent).toHaveLength(time + 1);
    await ends[time]?.();
  }

  expect(sent).toEqual([
    ['a', 'not for me'],
    ['b', 'kept'],
    ['b', 'new'],
    ['a', 'new'],
  ]);
  expect([...server.has.values()]).toEqual(['new', 'new', 'new']);
  expect(shown(judging)).toEqual(['a new', 'b new', 'c new', 'a']);
});

test('a verdict that cannot be saved is said, and the card shows what the server has', async () => {
  const { judging, ends } = await open();
  judging.judge('liked');
  judging.judge('kept');
  await ends[0]?.(false);
  await ends[1]?.();

  expect(shown(judging)).toEqual(['a new', 'b kept', 'c new', 'c']);
  expect(judging.getState().trouble).toBe(
    'The verdict on a was not saved. Syntone did not answer.',
  );

  judging.takeBack(); // not that of a, which it never had
  await ends[2]?.();
  expect(shown(judging)).toEqual(['a new', 'b new', 'c new', 'b']);
  expect(judging.getState().trouble).toBeDefined();
  judging.takeBack();
  expect(shown(judging)).toEqual(['a new', 'b new', 'c new', 'b']);

  judging.goTo('a');
  judging.judge('liked');
  await ends[3]?.();
  expect(judging.getState().trouble).toBeUndefined();
});

test('an undo that cannot be saved can be made again', async () => {
  const { judging, ends } = await open();
  judging.judge('not for me');
  await ends[0]?.();
  judging.takeBack();
  await ends[1]?.(false);
  expect(shown(judging)).toEqual(['a not for me', 'b new', 'c new', 'a']);
  expect(judging.getState().trouble).toContain('a was not saved');

  judging.takeBack();
  await ends[2]?.();
  expect(shown(judging)).toEqual(['a new', 'b new', 'c new', 'a']);
  expect(judging.getState().trouble).toBeUndefined();
});

test('when both the verdict and its undo cannot be saved, nothing is left to take back', async () => {
  const { judging, ends } = await open();
  judging.judge('liked');
  judging.takeBack();
  await ends[0]?.(false);
  await ends[1]?.(false);

  expect(shown(judging)).toEqual(['a new', 'b new', 'c new', 'a']);
  expect(judging.getState().audition.given).toEqual([]);
});

test('a verdict that was given elsewhere shows, and takes none away that waits here', async () => {
  const { judging, server, ends } = await open();
  judging.judge('liked');
  server.has.set('c', 'not for me');
  judging.readAgain();
  await pass();

  expect(shown(judging)).toEqual(['a liked', 'b new', 'c not for me', 'b']);
  await ends[0]?.();
  judging.takeBack();
  judging.takeBack(); // that of c is not one of this audition
  expect(shown(judging)).toEqual(['a new', 'b new', 'c not for me', 'a']);
});

test('an answer from before a save is not taken for the news', async () => {
  const { judging, server, ends } = await open();
  judging.judge('liked');
  judging.readAgain(); // its answer comes with a save in between
  const saved = ends[0]?.();
  await saved;

  expect(shown(judging)).toEqual(['a liked', 'b new', 'c new', 'b']);
  expect(server.asked.length).toBeGreaterThan(1);
});

test('judged tracks stay until the page is left; what can be taken back stays after that', async () => {
  const { judging, ends } = await open();
  judging.judge('liked');
  await ends[0]?.();
  judging.readAgain();
  await pass();
  expect(shown(judging)).toEqual(['a liked', 'b new', 'c new', 'b']);

  judging.close();
  judging.open();
  await pass();
  expect(shown(judging)).toEqual(['b new', 'c new', 'b']);

  judging.takeBack();
  await ends[1]?.();
  expect(shown(judging)).toEqual(['a new', 'b new', 'c new', 'a']);
});

test('while the server is away the page says so, and it is asked again', async () => {
  const { judging, server } = await open();
  server.isAway = true;
  judging.readAgain();
  await pass();
  expect(judging.getState().isAway).toBe(true);
  expect(shown(judging)).toEqual(['a new', 'b new', 'c new', 'a']);

  server.isAway = false;
  server.has.set('a', 'kept');
  await pass(5000);
  expect(judging.getState().isAway).toBe(false);
  expect(shown(judging)).toEqual(['a kept', 'b new', 'c new', 'a']);
});

test('an answer that comes once the page was left is not taken', async () => {
  const { judging } = await open();
  judging.readAgain();
  judging.close();
  await pass();
  expect(shown(judging)).toEqual([undefined]);
  expect(judging.getState().isThere).toBe(false);
});

test('a page that was left asks no more', async () => {
  const { judging, server } = await open();
  server.isAway = true;
  judging.readAgain();
  await pass();
  judging.close();
  const { length } = server.asked;
  await pass(60_000);
  judging.readAgain();
  await pass();
  expect(server.asked).toHaveLength(length);
});
