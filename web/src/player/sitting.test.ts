import { expect, test } from 'vitest';

import { clockFace, goOn, isOver } from './sitting';

const NOON = Date.UTC(2026, 2, 1, 12);
const MINUTE = 60_000;
const sitting = { played: 100, last: NOON };

test('what was played is added up', () => {
  const later = goOn(sitting, NOON + 250, 0.25);
  expect(later).toEqual({ played: 100.25, last: NOON + 250 });
  expect(goOn(later, NOON + 500, 0.25).played).toBe(100.5);
});

test('it stands while nothing sounds', () => {
  expect(goOn(sitting, NOON + 29 * MINUTE)).toEqual(sitting);
  // Many looks at it are no sound.
  const looked = goOn(goOn(sitting, NOON + 10 * MINUTE), NOON + 20 * MINUTE);
  expect(goOn(looked, NOON + 30 * MINUTE).played).toBe(0);
});

test('after 30 minutes without a sound another one starts at 0', () => {
  expect(goOn(sitting, NOON + 30 * MINUTE - 1).played).toBe(100);
  expect(goOn(sitting, NOON + 30 * MINUTE).played).toBe(0);
  expect(goOn(sitting, NOON + 8 * 60 * MINUTE, 0.25).played).toBe(0.25);
});

test('says when another one starts', () => {
  expect(isOver(sitting, NOON + 30 * MINUTE - 1)).toBe(false);
  expect(isOver(sitting, NOON + 30 * MINUTE)).toBe(true);
  expect(isOver(sitting, NOON + 60 * MINUTE, 3600)).toBe(false); // it sounded all the time
});

test('a page that was not asked for an hour while it played has gone on', () => {
  expect(goOn(sitting, NOON + 60 * MINUTE, 3600).played).toBe(3700);
});

test('a clock of the computer that was set back ends no sitting', () => {
  expect(goOn(sitting, NOON - 60 * MINUTE, 1).played).toBe(101);
});

test.each([
  [0, '0:00:00'],
  [59.99, '0:00:59'],
  [5047, '1:24:07'],
  [36_000, '10:00:00'],
])('%d s are shown as %s', (seconds, face) => {
  expect(clockFace(seconds)).toBe(face);
});
