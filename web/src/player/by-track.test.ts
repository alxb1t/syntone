import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { ByTrack } from './by-track';

beforeEach(() => vi.spyOn(console, 'error').mockReturnValue());
afterEach(() => vi.restoreAllMocks());

/** Likes, whose saves end when the test says so. */
function open() {
  const sent: { id: string; liked: boolean; end: (ok: boolean) => Promise<void> }[] = [];
  const refused = vi.fn();
  const likes = new ByTrack<boolean>(
    'The like',
    (id, liked) =>
      new Promise<void>((resolve, reject) => {
        const end = async (ok: boolean) => {
          if (ok) resolve();
          else reject(new Error('no server'));
          await new Promise(setImmediate);
        };
        sent.push({ id, liked, end });
      }),
    refused,
  );
  const asked = () => sent.map(({ id, liked }) => `${id} ${liked ? 'on' : 'off'}`);
  return { likes, sent, asked, refused };
}

test('one save at a time, and at the end the last press counts', async () => {
  const { likes, sent, asked, refused } = open();
  void likes.save('a', true, false);
  void likes.save('a', false, true);
  void likes.save('a', true, false);
  void likes.save('a', false, true);
  void likes.save('b', true, false); // another track waits for none
  expect(asked()).toEqual(['a on', 'b on']);

  await sent[0]?.end(true);
  expect(asked()).toEqual(['a on', 'b on', 'a off']);
  await sent[2]?.end(true);
  void likes.save('a', true, false);
  expect(asked()).toEqual(['a on', 'b on', 'a off', 'a on']);
  expect(refused).not.toHaveBeenCalled();
});

test('a save that fails gives back what the server has', async () => {
  const { likes, sent, refused } = open();
  void likes.save('a', true, false);
  await sent[0]?.end(false);
  expect(refused).toHaveBeenCalledExactlyOnceWith('a', false);
});

test('a save that fails is of no matter when another press took it back', async () => {
  const { likes, sent, asked, refused } = open();
  void likes.save('a', true, false);
  void likes.save('a', false, true);
  await sent[0]?.end(false);
  expect(asked()).toEqual(['a on']);
  expect(refused).not.toHaveBeenCalled();
});
