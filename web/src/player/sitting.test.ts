import { expect, test } from 'vitest';

import vector from '../../../docs/sitting.test-vector.json';
import { clockFace, goOn, isOver } from './sitting';

const inMilliseconds = (seconds: number) => Math.round(seconds * 1000);

test.each(vector.cases)('$name', ({ start, steps }) => {
  let sitting = { played: start.played, last: inMilliseconds(start.last) };
  for (const step of steps) {
    const now = inMilliseconds(step.now);
    const at = `at ${String(step.now)}`;
    expect(isOver(sitting, now, step.sound), at).toBe(step.isOver);
    sitting = goOn(sitting, now, step.sound);
    expect(sitting.played, at).toBeCloseTo(step.played, 6);
    expect(sitting.last, at).toBe(inMilliseconds(step.last));
  }
});

test.each(vector.faces)('$seconds s are shown as $face', ({ seconds, face }) => {
  expect(clockFace(seconds)).toBe(face);
});
