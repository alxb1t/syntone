import { expect, test } from 'vitest';

import { fakeTrack as track } from '../player/fakeTrack';
import { type Column, shown, sortedBy, START, type View } from './view';

const ORDERS = {
  categories: ['Electronic', 'Classical', 'Cinematic'].map((name) => ({ name, hue: 0 })),
  moods: ['Calm', 'Steady', 'Driving'],
};
// As the server gives them: the newest first.
const TRACKS = [
  track('d', { name: 'Harbor 10', mood: 'Driving' }),
  track('c', { name: 'harbor 9', category: 'Cinematic', tempo: null, liked: true }),
  track('b', { name: 'Élan', category: 'Classical', mood: 'Steady', tempo: 90.2, length: 200 }),
  track('a', { name: 'Zinc', category: 'Cinematic', tempo: 90.4, length: 400, liked: true }),
].map((track, i) => ({ ...track, made_at: `2026-12-${String(18 - i)}T12:00:00Z` }));

const ids = (view: Partial<View>) =>
  shown({ ...ORDERS, tracks: TRACKS }, { ...START, ...view })
    .map(({ id }) => id)
    .join('');
/** After so many clicks on this heading. */
const clicked = (column: Column, times = 1) => {
  let view = START;
  for (let i = 0; i < times; i++) view = sortedBy(view, column);
  return view;
};

test('all are shown at the start, the newest first', () => {
  expect(ids({})).toBe('dcba');
});

test.each<[string, Partial<View>, string]>([
  ['a category', { category: 'Cinematic' }, 'ca'],
  ['a mood', { mood: 'Calm' }, 'ca'],
  ['Favourites', { favourites: true }, 'ca'],
  ['a category and a mood', { category: 'Electronic', mood: 'Driving' }, 'd'],
  ['a mood and Favourites', { mood: 'Steady', favourites: true }, ''],
])('%s leaves only those that match', (_, filters, expected) => {
  expect(ids(filters)).toBe(expected);
});

// Equal ones are always the newest first.
test.each<[Column, string, string, string]>([
  ['name', 'as a person sorts them', 'bcda', 'adcb'],
  ['category', 'in the order of the categories', 'dbca', 'cabd'],
  ['mood', 'from calm to driving', 'cabd', 'dbca'],
  ['tempo', 'the slowest first, one without a tempo last both ways', 'dbac', 'abdc'],
  ['length', 'the shortest first', 'bdca', 'adcb'],
  ['liked', 'the liked first', 'cadb', 'dbca'],
])('a click on %s sorts %s, and a second one turns the order', (column, _, once, twice) => {
  expect(ids(clicked(column))).toBe(once);
  expect(ids(clicked(column, 2))).toBe(twice);
  expect(ids(clicked(column, 3))).toBe(once);
});

test('a click on Made turns the order of the start, and from another column it is the newest first', () => {
  expect(ids(clicked('made_at'))).toBe('abcd');
  expect(sortedBy(clicked('name', 2), 'made_at')).toEqual(START);
});

test('sorting keeps the filters', () => {
  expect(ids({ ...clicked('length', 2), category: 'Cinematic' })).toBe('ac');
  expect(sortedBy({ ...START, mood: 'Calm' }, 'name').mood).toBe('Calm');
});

test('a row that is kept is shown past every filter, in its place', () => {
  const view = { ...START, category: 'Classical', favourites: true };
  const kept = shown({ ...ORDERS, tracks: TRACKS }, { ...view, by: 'name' }, new Set(['d', 'a']));
  expect(kept.map(({ id }) => id).join('')).toBe('ad');
});
