import { expect, test } from 'vitest';

import { amount, bound, minutes, tempo } from './numbers';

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
  ['5', 5],
  ['5.01', null], // more than the most that the server takes
  ['25', null], // as a slip of the hand for 0.25
  ['1e999', null],
])('%o is an amount of %o dollars, when the most is 5', (typed, dollars) => {
  expect(amount(typed, 5)).toBe(dollars);
});

test('an amount that is none is said to be too small, or too large', () => {
  expect(['', '0.04', 'much'].map((typed) => bound(typed, 5))).toEqual([
    'at least $0.05',
    'at least $0.05',
    'at least $0.05',
  ]);
  expect(['5.01', '25', '1e999'].map((typed) => bound(typed, 5))).toEqual([
    'at most $5.00',
    'at most $5.00',
    'at most $5.00',
  ]);
});

test('a tempo and a length have the bounds of the design', () => {
  expect(['39', '40', '180', '181', ''].map(tempo)).toEqual([null, 40, 180, null, null]);
  expect(['0.5', '1', '2.5', '10', '11', ''].map(minutes)).toEqual([null, 1, 2.5, 10, null, null]);
});
