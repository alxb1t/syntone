/** The pulse rule of docs/pulse.md, which says why. The Mac app has the same one in Swift. */

import type { PulseStrength } from '../parts';

/** How far the gain dips between two pulses. */
export const DEPTHS: Record<PulseStrength, number> = { Off: 0, Low: 0.3, Medium: 0.5, High: 0.75 };

const RATE = 16; // pulses a second, where no beat bends it
const SMOOTHING = 0.02; // seconds, the time constant of a change of depth

/** What a sample at `time` in the track is multiplied by. `beats` rise; both are in seconds. */
export function gainAt(beats: readonly number[], time: number, depth: number): number {
  return 1 - (depth * (1 - Math.cos(2 * Math.PI * turnsAt(beats, time)))) / 2;
}

/** The pulses counted so far: a whole number at the top of each one, and so on every beat. */
function turnsAt(beats: readonly number[], time: number): number {
  const following = firstAfter(beats, time);
  const last = beats[following - 1];
  const next = beats[following];
  if (last !== undefined && next !== undefined) {
    const gap = next - last;
    return (Math.max(1, Math.round(RATE * gap)) * (time - last)) / gap;
  }
  return RATE * (time - (last ?? next ?? 0));
}

/** The index of the first beat after `time`, or how many beats there are. */
function firstAfter(beats: readonly number[], time: number): number {
  let [low, high] = [0, beats.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((beats[middle] ?? 0) > time) high = middle;
    else low = middle + 1;
  }
  return low;
}

/** A depth that goes smoothly, sample by sample, to the one it is set to. */
export class SmoothDepth {
  target: number;
  private readonly share: number;

  constructor(
    public now: number,
    sampleRate: number,
  ) {
    this.target = now;
    this.share = 1 - Math.exp(-1 / (SMOOTHING * sampleRate));
  }

  next(): number {
    this.now += (this.target - this.now) * this.share;
    return this.now;
  }
}
