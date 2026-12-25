import { expect, test } from 'vitest';

import { matches } from './selection';

const track = { category: 'Cinematic', mood: 'Calm', liked: false };
const everything = { favourites: false, category: null, mood: null };

test.each([
  [{}, true],
  [{ category: 'Cinematic' }, true],
  [{ category: 'Classical' }, false],
  [{ mood: 'Calm' }, true],
  [{ mood: 'Driving' }, false],
  [{ category: 'Cinematic', mood: 'Calm' }, true],
  [{ category: 'Cinematic', mood: 'Driving' }, false],
  [{ category: 'Classical', mood: 'Calm' }, false],
  [{ favourites: true }, false],
])('a Cinematic · Calm track and the selection %o: %s', (selection, expected) => {
  expect(matches(track, { ...everything, ...selection })).toBe(expected);
});

test('a liked track is one of the Favourites', () => {
  expect(matches({ ...track, liked: true }, { ...everything, favourites: true })).toBe(true);
});
