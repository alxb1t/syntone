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

  shelf.keep(['a']);
  expect(signals()).toEqual([false, true]);
  loads[1]?.end(new Error('called off'));
  await expect(b).rejects.toThrow();
  expect(await shelf.get('a')).toBe('audio');

  shelf.keep([]);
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
  shelf.keep([]);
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
  shelf.keep(['a', 'b', 'c']); // there is still no place for it, and it waits on
  await settle();
  expect(begun(loads)).toEqual(['a', 'b']);

  shelf.keep(['b', 'c']);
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
  shelf.keep(['a', 'd', 'b', 'c']);
  expect(begun(loads)).toEqual(['a', 'b', 'd']);

  shelf.keep(['a', 'd']);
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
  shelf.keep(['a', 'c']);
  expect(signals()).toEqual([false, true]);
  await settle();
  expect(begun(loads)).toEqual(['a', 'b']);
  await end(1);
  expect(begun(loads)).toEqual(['a', 'b', 'c']);
  await end(2);
  expect(await c).toBe('audio');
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
  shelf.keep(['a', 'small', 'b', 'small too', 'c']);
  expect(begun(loads)).toEqual(['a', 'small', 'b', 'small too']);
  await end(0);
  await end(2);
  shelf.keep(['small', 'b', 'c']);
  expect(begun(loads)).toEqual(['a', 'small', 'b', 'small too', 'c']);
});
