import { expect, test } from 'vitest';

import { gainFor } from './loudness';

test.each([
  ['a loud track is turned down to -16 LUFS', -10, -6],
  ['one at -16 LUFS stays', -16, 0],
  ['a quiet one is turned up', -25, 9],
  ['but by no more than 12 dB', -40, 12],
  ['one of which it is not known stays', null, 0],
])('%s', (_, loudness, decibels) => {
  expect(20 * Math.log10(gainFor(loudness))).toBeCloseTo(decibels, 9);
});
