import { expect, test } from 'vitest';

import { labelOf, matches } from './selection';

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

test.each([
  [{}, 'Everything'],
  [{ category: 'Cinematic' }, 'Cinematic'],
  [{ mood: 'Calm' }, 'Calm'],
  [{ category: 'Cinematic', mood: 'Calm' }, 'Cinematic · Calm'],
  [{ favourites: true }, 'Favourites'],
])('the selection %o is called %s', (selection, label) => {
  expect(labelOf({ ...everything, ...selection })).toBe(label);
});
