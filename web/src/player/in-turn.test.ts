import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { InTurn } from './in-turn';

beforeEach(() => vi.spyOn(console, 'error').mockReturnValue());
afterEach(() => vi.restoreAllMocks());

/** Saves that end when the test says so. */
function open() {
  const sent: string[] = [];
  const ends: ((ok: boolean) => Promise<void>)[] = [];
  const saves = new InTurn<string>(
    'The word',
    (value) =>
      new Promise<void>((resolve, reject) => {
        sent.push(value);
        ends.push(async (ok) => {
          if (ok) resolve();
          else reject(new Error('no server'));
          await new Promise(setImmediate);
        });
      }),
  );
  return { saves, sent, ends };
}

test('one save waits for the other, only the last of those that wait is sent', async () => {
  const { saves, sent, ends } = open();
  for (const value of ['a', 'b', 'c']) void saves.save(value);
  expect(sent).toEqual(['a']);
  await ends[0]?.(true);
  expect(sent).toEqual(['a', 'c']);
  await ends[1]?.(true);
  expect(sent).toEqual(['a', 'c']);

  void saves.save('d');
  expect(sent).toEqual(['a', 'c', 'd']);
});

test('a save that fails holds back none after it', async () => {
  const { saves, sent, ends } = open();
  void saves.save('a');
  void saves.save('b');
  await ends[0]?.(false);
  expect(sent).toEqual(['a', 'b']);
  await ends[1]?.(false);
  void saves.save('c');
  expect(sent).toEqual(['a', 'b', 'c']);
  expect(console.error).toHaveBeenCalledTimes(2);
});
