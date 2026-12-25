import { afterEach, expect, test, vi } from 'vitest';

import { clock, day, dollars, timeOfDay } from './words';

afterEach(() => {
  vi.useRealTimers();
});

test.each([
  [0, '0:00'],
  [374.9, '6:14'],
  [3600, '1:00:00'],
  [4205, '1:10:05'],
])('%d seconds on the session clock are %s', (seconds, words) => {
  expect(clock(seconds)).toBe(words);
});

test.each([
  [0, '$0.00'],
  [0.0001, '$0.01'],
  [0.0348, '$0.04'],
  [0.04, '$0.04'],
  [0.07 * 3, '$0.21'], // a hair more than 0.21 to the machine
])('%d dollars are rounded up to the cent: %s', (cost, words) => {
  expect(dollars(cost)).toBe(words);
});

test('a time of day has 24 hours', () => {
  expect(timeOfDay(new Date(2026, 11, 25, 14, 5).toISOString())).toBe('14:05');
});

test.each([
  [new Date(2026, 11, 18, 0, 5), '18 Dec'],
  [new Date(2026, 0, 1), '1 Jan'],
  [new Date(2025, 11, 31, 23, 55), '31 Dec 2025'],
])('a day is the local one, with its year when that is not this one: %s', (time, words) => {
  vi.setSystemTime(new Date(2026, 11, 25));
  expect(day(time.toISOString())).toBe(words);
});
