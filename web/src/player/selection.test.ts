import { expect, test } from 'vitest';

import { countOf, instead, isSame, labelOf, matches, thatExists } from './selection';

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

test('two selections are the same when all of it is', () => {
  const calm = { ...everything, mood: 'Calm' };
  expect(isSame(calm, { ...calm })).toBe(true);
  expect(isSame(calm, { ...calm, category: 'Cinematic' })).toBe(false);
  expect(isSame(calm, everything)).toBe(false);
  expect(isSame({ ...everything, favourites: true }, everything)).toBe(false);
});

const LISTS = {
  categories: ['Electronic', 'Classical', 'Cinematic'].map((name) => ({ name, hue: 0 })),
  moods: ['Calm', 'Steady', 'Driving'],
};

/** So many tracks of each kind, such as `Classical Calm`. */
const tracksOf = (counts: Record<string, number>) =>
  Object.entries(counts).flatMap(([kind, count]) => {
    const [category = '', mood = ''] = kind.split(' ');
    return Array.from({ length: count }, (_, i) => ({
      id: `${kind} ${String(i)}`,
      name: kind,
      category,
      mood,
      length: 300,
      loudness: null,
      liked: false,
    }));
  });

test('the tracks of a selection are counted', () => {
  const tracks = tracksOf({ 'Classical Calm': 1, 'Cinematic Calm': 2 });
  expect(countOf(tracks, everything)).toBe(3);
  expect(countOf(tracks, { ...everything, category: 'Classical' })).toBe(1);
  expect(countOf(tracks, { ...everything, favourites: true })).toBe(0);
});

test.each([
  // The nearest mood of the category, then the category alone.
  [
    'Classical Driving',
    { 'Classical Calm': 5, 'Classical Steady': 4 },
    ['Classical · Steady', 'Classical'],
  ],
  ['Classical Driving', { 'Classical Calm': 5 }, ['Classical · Calm', 'Classical']],
  [
    'Classical Calm',
    { 'Classical Driving': 1, 'Electronic Calm': 1 },
    ['Classical · Driving', 'Classical'],
  ],
  // The calmer one on a tie.
  [
    'Classical Steady',
    { 'Classical Driving': 9, 'Classical Calm': 1 },
    ['Classical · Calm', 'Classical'],
  ],
  // The category has none at all: the mood without it.
  ['Classical Calm', { 'Electronic Calm': 1, 'Electronic Driving': 1 }, ['Calm', 'Everything']],
  // And nor has the mood: only the wider one is left.
  ['Classical Calm', { 'Electronic Driving': 1 }, ['Everything']],
  ['Classical', { 'Electronic Driving': 1 }, ['Everything']],
  // Without a category it is the nearest mood too.
  [' Calm', { 'Electronic Driving': 1, 'Classical Steady': 1 }, ['Steady', 'Everything']],
  ['Favourites', { 'Electronic Driving': 1 }, ['Everything']],
  ['', {}, []],
])('nothing in “%s” of %o: it offers %o', (empty, counts, expected) => {
  const [category = '', mood = ''] = empty.split(' ');
  const selection =
    empty === 'Favourites'
      ? { ...everything, favourites: true }
      : { favourites: false, category: category || null, mood: mood || null };
  const offers = instead({ ...LISTS, tracks: tracksOf(counts), selection });
  expect(offers.map(labelOf)).toEqual(expected);
});

test.each([
  [{ category: 'Cinematic', mood: 'Calm' }, 'Cinematic · Calm'],
  [{ category: 'Polka', mood: 'Calm' }, 'Calm'],
  [{ category: 'Cinematic', mood: 'Angry' }, 'Cinematic'],
  [{ category: 'Polka' }, 'Everything'],
  [{ favourites: true }, 'Favourites'],
])('of the saved selection %o there is still %s', (saved, expected) => {
  expect(labelOf(thatExists({ ...everything, ...saved }, LISTS))).toBe(expected);
});
