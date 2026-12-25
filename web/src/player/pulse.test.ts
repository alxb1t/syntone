import { expect, test } from 'vitest';

import vector from '../../../docs/pulse.test-vector.json';
import { PULSE_STRENGTHS, type PulseStrength } from '../parts';
import { DEPTHS, gainAt, SmoothDepth } from './pulse';

const RATE = 48_000;

test('each strength has the depth of the page', () => {
  expect(DEPTHS).toEqual(vector.strengths);
});

test.each(vector.cases)('$name: the gain is the one of the page', ({ beats, points }) => {
  for (const { time, gain } of points) {
    for (const strength of PULSE_STRENGTHS) {
      expect(gainAt(beats, time, DEPTHS[strength]), `${strength} at ${String(time)}`).toBeCloseTo(
        gain[strength],
        9,
      );
    }
  }
});

/** How often the gain comes to its full level after `from`, up to and with `to`. */
function peaks(beats: number[], from: number, to: number) {
  const steps = 20_000;
  const gain = (step: number) => gainAt(beats, from + ((to - from) * step) / steps, 0.5);
  let count = 0;
  for (let step = 1; step <= steps; step++) {
    if (gain(step) >= gain(step - 1) && gain(step) > gain(step + 1)) count++;
  }
  return count;
}

test.each(vector.cases)('$name: a whole number of pulses between two beats', (given) => {
  const { beats, pulses } = given;
  expect(beats.slice(1).map((beat, i) => peaks(beats, beats[i] ?? 0, beat))).toEqual(pulses);
});

test.each(vector.changes)('a change from $from to $to is as smooth as the page says', (change) => {
  const depth = new SmoothDepth(DEPTHS[change.from as PulseStrength], RATE);
  depth.target = DEPTHS[change.to as PulseStrength];
  let sample = 0;
  for (const point of change.points) {
    for (; sample < Math.round(point.after * RATE); sample++) depth.next();
    expect(depth.now, `after ${String(point.after)}`).toBeCloseTo(point.depth, 9);
  }
});

test('a change during a change starts from the depth of that moment', () => {
  const depth = new SmoothDepth(DEPTHS.Medium, RATE);
  const go = (to: PulseStrength, after: number) => {
    depth.target = DEPTHS[to];
    for (let sample = 0; sample < Math.round(after * RATE); sample++) depth.next();
  };
  go('High', 0.01);
  const there = 0.75 + (0.5 - 0.75) * Math.exp(-0.01 / 0.02); // the formula of the page
  expect(depth.now).toBeCloseTo(there, 9);
  go('Off', 0.005);
  expect(depth.now).toBeCloseTo(there * Math.exp(-0.005 / 0.02), 9);
});

test('a track starts at the depth that is set', () => {
  expect(new SmoothDepth(DEPTHS.High, RATE).next()).toBe(DEPTHS.High);
});
