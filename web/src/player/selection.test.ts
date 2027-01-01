import { expect, test } from 'vitest';

import vector from '../../../docs/selection.test-vector.json';
import { fakeTrack } from './fakeTrack';
import { countOf, instead, isSame, labelOf, thatExists } from './selection';

const categories = vector.categories.map((name) => ({ name, hue: 0 }));
const { moods } = vector;

/** As many of each kind as the file says. */
const tracksOf = (kinds: { category: string; mood: string; liked: boolean; count: number }[]) =>
  kinds.flatMap(({ count, ...kind }) =>
    Array.from({ length: count }, (_, i) => fakeTrack(String(i), kind)),
  );

test.each(vector.labels)('$selection is called $label', ({ selection, label }) => {
  expect(labelOf(selection)).toBe(label);
});

test.each(vector.counts)('$name: the tracks of each selection', ({ tracks, selections }) => {
  for (const { selection, count } of selections) {
    expect(countOf(tracksOf(tracks), selection), labelOf(selection)).toBe(count);
  }
});

test.each(vector.instead)('nothing matches: $name', ({ tracks, selection, offers }) => {
  const offered = instead({ tracks: tracksOf(tracks), selection, moods });
  expect(offered).toEqual(offers);
});

test.each(vector.saved)('of the saved $saved there is still $left', ({ saved, left }) => {
  expect(thatExists(saved, { categories, moods })).toEqual(left);
});

test('two selections are the same when all of it is', () => {
  const everything = { favourites: false, category: null, mood: null };
  const calm = { ...everything, mood: 'Calm' };
  expect(isSame(calm, { ...calm })).toBe(true);
  expect(isSame(calm, { ...calm, category: 'Cinematic' })).toBe(false);
  expect(isSame(calm, everything)).toBe(false);
  expect(isSame({ ...everything, favourites: true }, everything)).toBe(false);
});
