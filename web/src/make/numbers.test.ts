import { expect, test } from 'vitest';

import { amount, minutes, tempo } from './numbers';

test.each([
  ['0.25', 0.25],
  ['1', 1],
  ['0.05', 0.05],
  ['0.29', 0.29],
  ['0.299', 0.29], // whole cents, and never more than was typed
  ['0.04', null],
  ['0', null],
  ['-1', null],
  ['', null],
  ['1e999', null],
])('%o is an amount of %o dollars', (typed, dollars) => {
  expect(amount(typed)).toBe(dollars);
});

test('a tempo and a length have the bounds of the design', () => {
  expect(['39', '40', '180', '181', ''].map(tempo)).toEqual([null, 40, 180, null, null]);
  expect(['0.5', '1', '2.5', '10', '11', ''].map(minutes)).toEqual([null, 1, 2.5, 10, null, null]);
});
