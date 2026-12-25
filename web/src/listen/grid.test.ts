import { expect, test } from 'vitest';

import { countOf, labelOf } from '../player/selection';
import { type Cell, gridOf, startOf, step } from './grid';

const KINDS: [category: string, mood: string, liked: boolean][] = [
  ['Electronic', 'Calm', true],
  ['Electronic', 'Driving', false],
  ['Cinematic', 'Steady', false],
];
const tracks = KINDS.map(([category, mood, liked], i) => ({
  id: String(i),
  name: String(i),
  category,
  mood,
  liked,
  length: 300,
  loudness: null,
}));
const library = {
  categories: ['Electronic', 'Classical', 'Cinematic'].map((name) => ({ name, hue: 0 })),
  moods: ['Calm', 'Steady', 'Driving'],
  tracks,
};
const grid = gridOf(library);
/*
 *              Any  Calm  Steady  Driving
 * Favourites 1
 * Any           3     1      1       1
 * Electronic    2     1      0       1
 * Classical     0     0      0       0
 * Cinematic     1     0      1       0
 */

test('Favourites, then each category and any with each mood and any, with their counts', () => {
  expect(grid.map((row) => row.map(({ selection }) => labelOf(selection)))).toEqual([
    ['Favourites'],
    ['Everything', 'Calm', 'Steady', 'Driving'],
    ['Electronic', 'Electronic · Calm', 'Electronic · Steady', 'Electronic · Driving'],
    ['Classical', 'Classical · Calm', 'Classical · Steady', 'Classical · Driving'],
    ['Cinematic', 'Cinematic · Calm', 'Cinematic · Steady', 'Cinematic · Driving'],
  ]);
  expect(grid.map((row) => row.map(({ count }) => count))).toEqual([
    [1],
    [3, 1, 1, 1],
    [2, 1, 0, 1],
    [0, 0, 0, 0],
    [1, 0, 1, 0],
  ]);
  for (const { selection, count } of grid.flat()) expect(count).toBe(countOf(tracks, selection));
});

const cell = (label: string): Cell => {
  const found = grid.flat().find(({ selection }) => labelOf(selection) === label);
  if (!found) throw new Error(label);
  return found;
};

test.each([
  ['Everything', 'ArrowRight', 'Calm'],
  ['Calm', 'ArrowLeft', 'Everything'],
  ['Everything', 'ArrowLeft', 'Everything'], // the edge
  ['Driving', 'ArrowRight', 'Driving'],
  ['Everything', 'ArrowUp', 'Favourites'],
  ['Driving', 'ArrowUp', 'Favourites'],
  ['Favourites', 'ArrowDown', 'Everything'],
  ['Favourites', 'ArrowRight', 'Favourites'],
  ['Calm', 'ArrowDown', 'Electronic · Calm'],
  // Over those without a track.
  ['Electronic · Calm', 'ArrowRight', 'Electronic · Driving'],
  ['Electronic', 'ArrowDown', 'Cinematic'],
  ['Cinematic · Steady', 'ArrowUp', 'Steady'],
  ['Cinematic · Steady', 'ArrowLeft', 'Cinematic'],
  ['Electronic · Calm', 'ArrowDown', 'Electronic · Calm'], // none further down
] as const)('from %s %s goes to %s', (from, key, to) => {
  expect(labelOf(step(grid, cell(from), key).selection)).toBe(to);
});

test('every cell with a track is reached from every other one', () => {
  const able = grid.flat().filter(({ count }) => count > 0);
  for (const from of able) {
    const reached = new Set([from]);
    for (const at of reached) {
      for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'] as const) {
        reached.add(step(grid, at, key));
      }
    }
    expect(reached).toEqual(new Set(able));
  }
});

test('it starts on the current selection, and on the first with tracks when that has none', () => {
  const start = (category: string | null, mood: string | null) =>
    labelOf(
      startOf(grid, { favourites: false, category, mood })?.selection ??
        cell('Classical').selection,
    );
  expect(start('Cinematic', 'Steady')).toBe('Cinematic · Steady');
  expect(start('Classical', 'Driving')).toBe('Favourites');
  expect(startOf(gridOf({ ...library, tracks: [] }), cell('Everything').selection)).toBeUndefined();
});
