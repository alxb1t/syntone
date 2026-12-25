import { expect, test } from 'vitest';

import { Shelf } from './shelf';

/** A shelf whose loads end when the test says so. */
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
  );
  return { shelf, loads };
}

test('a track is loaded once, also when it is asked for again before it is there', async () => {
  const { shelf, loads } = open();
  const both = Promise.all([shelf.get('a'), shelf.get('a')]);
  loads[0]?.end('audio');
  expect(await both).toEqual(['audio', 'audio']);
  expect(await shelf.get('a')).toBe('audio');
  expect(loads).toHaveLength(1);
});

test('only those to keep stay, and what is still on its way for another is called off', async () => {
  const { shelf, loads } = open();
  void shelf.get('a');
  loads[0]?.end('audio');
  const b = shelf.get('b');

  shelf.keep(['a']);
  expect(loads.map(({ signal }) => signal.aborted)).toEqual([false, true]);
  loads[1]?.end(new Error('called off'));
  await expect(b).rejects.toThrow();
  expect(await shelf.get('a')).toBe('audio');

  shelf.keep([]);
  void shelf.get('a');
  expect(loads.map(({ id }) => id)).toEqual(['a', 'b', 'a']);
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
