import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

import { expect, test } from 'vitest';

import { Shelf } from './shelf';

/** A shelf whose loads end when the test says so. Those whose name begins with `small` are small. */
function open() {
  const loads: { id: string; signal: AbortSignal; end: (value: string | Error) => void }[] = [];
  const shelf = new Shelf(
    (id, signal) =>
      new Promise<string>((resolve, reject) => {
        const end = (value: string | Error) => {
          if (value instanceof Error) reject(value);
          else resolve(value);
        };
        loads.push({ id, signal, end });
      }),
    (id) => id.startsWith('small'),
  );
  /** Ends the load that began at this place, and waits until that is known. */
  const end = async (i: number, value: string | Error = 'audio') => {
    loads[i]?.end(value);
    await settle();
  };
  return { shelf, end, signals: () => loads.map(({ signal }) => signal.aborted), loads };
}

const NONE: ReadonlySet<string> = new Set();
const settle = () => new Promise((resolve) => setTimeout(resolve));

type Loads = ReturnType<typeof open>['loads'];
const begun = (loads: Loads) => loads.map(({ id }) => id);

test('a track is loaded once, also when it is asked for again before it is there', async () => {
  const { shelf, loads } = open();
  const both = Promise.all([shelf.get('a'), shelf.get('a')]);
  loads[0]?.end('audio');
  expect(await both).toEqual(['audio', 'audio']);
  expect(await shelf.get('a')).toBe('audio');
  expect(loads).toHaveLength(1);
});

test('only those to keep stay, and what is still on its way for another is called off', async () => {
  const { shelf, loads, signals, end } = open();
  void shelf.get('a');
  await end(0);
  const b = shelf.get('b');

  shelf.keep(NONE, ['a']);
  expect(signals()).toEqual([false, true]);
  loads[1]?.end(new Error('called off'));
  await expect(b).rejects.toThrow();
  expect(await shelf.get('a')).toBe('audio');

  shelf.keep(NONE, []);
  void shelf.get('a');
  expect(begun(loads)).toEqual(['a', 'b', 'a']);
});

test('a track that failed is tried again when it is asked for again', async () => {
  const { shelf, loads } = open();
  const failed = shelf.get('a');
  loads[0]?.end(new Error('404'));
  await expect(failed).rejects.toThrow('404');

  const again = shelf.get('a');
  loads[1]?.end('audio');
  expect(await again).toBe('audio');
});

test('a load that was called off does not take the place of a later one', async () => {
  const { shelf, loads } = open();
  const first = shelf.get('a');
  shelf.keep(NONE, []);
  const second = shelf.get('a');
  loads[0]?.end(new Error('called off'));
  await expect(first).rejects.toThrow();

  expect(shelf.get('a')).toBe(second);
});

test('a third one is loaded only once one of two is let go of', async () => {
  const { shelf, loads, end } = open();
  void shelf.get('a');
  void shelf.get('b');
  await end(0);
  await end(1);
  const c = shelf.get('c');
  shelf.keep(new Set('a'), ['a', 'b', 'c']); // there is still no place for it, and it waits on
  await settle();
  expect(begun(loads)).toEqual(['a', 'b']);

  shelf.keep(new Set('b'), ['b', 'c']);
  expect(begun(loads)).toEqual(['a', 'b', 'c']);
  await end(2);
  expect(await c).toBe('audio');
});

test('the first of those to keep have the places, whichever was there or asked for before', async () => {
  const { shelf, loads, end } = open();
  void shelf.get('a');
  void shelf.get('b');
  await end(0);
  await end(1);
  const c = shelf.get('c');
  void shelf.get('d');
  shelf.keep(new Set('a'), ['d', 'b', 'c']);
  expect(begun(loads)).toEqual(['a', 'b', 'd']);

  shelf.keep(new Set('a'), ['d']);
  await expect(c).rejects.toThrow(); // it has not begun, and never does
  await end(2);
  expect(begun(loads)).toEqual(['a', 'b', 'd']);
});

test('one that was called off has its place until it has ended, as decoding goes on to its end', async () => {
  const { shelf, loads, signals, end } = open();
  void shelf.get('a');
  void shelf.get('b');
  await end(0);
  const c = shelf.get('c');
  shelf.keep(new Set('a'), ['a', 'c']);
  expect(signals()).toEqual([false, true]);
  await settle();
  expect(begun(loads)).toEqual(['a', 'b']);
  await end(1);
  expect(begun(loads)).toEqual(['a', 'b', 'c']);
  await end(2);
  expect(await c).toBe('audio');
});

test('the one that somebody waits for takes a third place, and the one after it waits until there are two', async () => {
  const { shelf, loads, end } = open();
  void shelf.get('a');
  void shelf.get('b');
  await end(0);
  await end(1);
  const c = shelf.get('c');
  shelf.keep(new Set('ab'), ['c', 'd']);
  expect(begun(loads)).toEqual(['a', 'b', 'c']);
  await end(2);
  expect(await c).toBe('audio');

  void shelf.get('d');
  shelf.keep(new Set('ab'), ['c', 'd']);
  shelf.keep(new Set('bc'), ['c', 'd']);
  await settle();
  expect(begun(loads)).toEqual(['a', 'b', 'c']);
  shelf.keep(new Set('c'), ['c', 'd']);
  expect(begun(loads)).toEqual(['a', 'b', 'c', 'd']);
});

test('there is never a fourth, and then the one that somebody waits for is the first to come', async () => {
  const { shelf, loads, end } = open();
  void shelf.get('a');
  void shelf.get('b');
  await end(0);
  await end(1);
  void shelf.get('c');
  shelf.keep(new Set('ab'), ['c']);
  void shelf.get('e');
  const d = shelf.get('d');
  shelf.keep(new Set('ab'), ['d', 'e']); // `c` is called off, and decoded to its end
  await settle();
  expect(begun(loads)).toEqual(['a', 'b', 'c']);
  await end(2);
  expect(begun(loads)).toEqual(['a', 'b', 'c', 'd']);
  await end(3);
  expect(await d).toBe('audio');
});

test('a third one that nobody waits for any more is called off, and waits for a place when it is asked for again', async () => {
  const { shelf, loads, signals, end } = open();
  for (const id of 'ab') void shelf.get(id);
  await end(0);
  await end(1);
  shelf.keep(new Set('ab'), ['c', 'd']);
  expect(begun(loads)).toEqual(['a', 'b', 'c']); // at once, and before anybody asks for it
  const first = shelf.get('c');
  shelf.keep(new Set('ab'), ['b', 'c']);
  expect(signals()).toEqual([false, false, true]);
  const second = shelf.get('c');
  await end(2, new Error('called off'));
  await expect(first).rejects.toThrow('called off');
  expect(begun(loads)).toEqual(['a', 'b', 'c']);
  shelf.keep(new Set('b'), ['b', 'c']);
  await end(3);
  expect(await second).toBe('audio');
});

test('three that sound have their places until they are over, whatever is asked for', async () => {
  const { shelf, loads, signals, end } = open();
  for (const id of 'abc') void shelf.get(id);
  shelf.keep(new Set('ab'), ['c']);
  for (const i of [0, 1, 2]) await end(i);
  void shelf.get('d');
  shelf.keep(new Set('abc'), ['d']);
  await settle();
  expect(begun(loads)).toEqual(['a', 'b', 'c']);
  void shelf.get('e');
  shelf.keep(new Set('abc'), ['c', 'e']);
  for (const id of 'abc') void shelf.get(id);
  expect(begun(loads)).toEqual(['a', 'b', 'c']);
  expect(signals()).toEqual([false, false, false]);
});

test('one that is there and that nobody waits for does not stay as the third', async () => {
  const { shelf, loads, end } = open();
  void shelf.get('a');
  void shelf.get('b');
  await end(0);
  await end(1);
  void shelf.get('c');
  shelf.keep(new Set('a'), ['c', 'b']);
  expect(begun(loads)).toEqual(['a', 'b', 'c']);
  await end(2);
  void shelf.get('b'); // it was let go of
  expect(begun(loads)).toEqual(['a', 'b', 'c']);
  shelf.keep(new Set('c'), ['c', 'b']);
  expect(begun(loads)).toEqual(['a', 'b', 'c', 'b']);
});

test('one that failed gives its place to the next', async () => {
  const { shelf, loads, end } = open();
  void shelf.get('a');
  const b = shelf.get('b');
  void shelf.get('c');
  expect(begun(loads)).toEqual(['a', 'b']);
  void end(1, new Error('404'));
  await expect(b).rejects.toThrow('404');
  await settle();
  expect(begun(loads)).toEqual(['a', 'b', 'c']);
});

test('a small one needs no place', async () => {
  const { shelf, loads, end } = open();
  void shelf.get('a');
  void shelf.get('small');
  void shelf.get('b');
  void shelf.get('small too');
  void shelf.get('c');
  shelf.keep(new Set(['a', 'small']), ['b', 'small too', 'c']);
  expect(begun(loads)).toEqual(['a', 'small', 'b', 'small too']);
  await end(0);
  await end(2);
  shelf.keep(new Set(['small']), ['b', 'c']);
  expect(begun(loads)).toEqual(['a', 'small', 'b', 'small too', 'c']);
});

/** Like a request of Chrome: until it is answered, it holds an error, and with that whatever called for it. */
function openLikeChrome() {
  setFlagsFromString('--expose-gc');
  const gc = runInNewContext('gc') as () => void;
  const requests = new Map<string, { error: Error; end: () => void }>();
  const made = new Map<string, WeakRef<object>>();
  const shelf = new Shelf<object>(
    (id) =>
      new Promise((resolve) => {
        const end = () => {
          const audio = { id };
          made.set(id, new WeakRef(audio));
          requests.delete(id);
          resolve(audio);
        };
        requests.set(id, { error: new Error('It may fail'), end });
      }),
    () => false,
  );
  const end = async (id: string) => {
    requests.get(id)?.end();
    await settle();
  };
  const isInMemory = async (id: string) => {
    await settle();
    gc();
    return made.get(id)?.deref() !== undefined;
  };
  return { shelf, end, isInMemory, asked: () => [...requests.keys()] };
}

test('one that is let go of is not in memory while the one in its place is on its way', async () => {
  const { shelf, end, isInMemory, asked } = openLikeChrome();
  shelf.keep(NONE, ['a', 'b']);
  void shelf.get('b');
  await end('a');
  await end('b');
  void shelf.get('c');
  shelf.keep(new Set('a'), ['b', 'c']);
  expect(await isInMemory('a')).toBe(true);
  shelf.keep(NONE, ['b', 'c']);
  expect(asked()).toEqual(['c']);
  expect(await isInMemory('a')).toBe(false);
  expect(await isInMemory('b')).toBe(true);
});

test('nor is one that was called off, once it has ended', async () => {
  const { shelf, end, isInMemory, asked } = openLikeChrome();
  shelf.keep(NONE, ['a', 'b']);
  void shelf.get('b');
  await end('a');
  void shelf.get('c');
  shelf.keep(NONE, ['a', 'c']); // `b` is called off
  expect(asked()).toEqual(['b']);
  await end('b');
  expect(asked()).toEqual(['c']);
  expect(await isInMemory('b')).toBe(false);
  expect(await isInMemory('a')).toBe(true);
});
