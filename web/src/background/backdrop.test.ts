import { expect, test } from 'vitest';

import vector from '../../../docs/design/background/backdrop.test-vector.json';
import { backdrop } from './backdrop';

/** Every number in it, with the way to it: `fields.0.x`. */
function numbers(value: unknown, path = ''): [string, number][] {
  if (typeof value === 'number') return [[path, value]];
  return Object.entries(value as object).flatMap(([key, part]) =>
    numbers(part, path ? `${path}.${key}` : key),
  );
}

test.each(vector)('$id has the numbers of the design', ({ id, hue, m, result }) => {
  const drawn = new Map(numbers(backdrop(id, hue, m)));
  const expected = numbers(result);
  expect([...drawn.keys()].sort()).toEqual(expected.map(([path]) => path).sort());
  for (const [path, value] of expected) {
    expect(Math.abs((drawn.get(path) ?? NaN) - value), path).toBeLessThanOrEqual(1e-9);
  }
});

test('without a track there are only the rings, a little above the middle', () => {
  const { rings } = backdrop('any', 0, 100);
  expect(backdrop(undefined, 0, 100)).toEqual({ fields: [], rings, ringCentre: { x: 50, y: 38 } });
});
