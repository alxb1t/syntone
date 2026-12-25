import { beforeAll, expect, test, vi } from 'vitest';

import type { ModulatorOptions, ToModulator } from './modulator';
import { gainAt } from './pulse';

interface Modulator {
  port: { onmessage: (event: { data: ToModulator }) => void };
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}
type Maker = new (options: { processorOptions: ModulatorOptions }) => Modulator;

const RATE = 48_000;
const BLOCK = 128;
let make: Maker;

/** What the audio thread has around the modulator. */
beforeAll(async () => {
  vi.stubGlobal('sampleRate', RATE);
  vi.stubGlobal(
    'AudioWorkletProcessor',
    class {
      port = {};
    },
  );
  vi.stubGlobal('registerProcessor', (_: string, processor: Maker) => {
    make = processor;
  });
  await import('./modulator');
});

/** The gain in the block that starts at this sample. */
function play(modulator: Modulator, from: number) {
  vi.stubGlobal('currentFrame', from);
  const out = new Float32Array(BLOCK);
  modulator.process([[new Float32Array(BLOCK).fill(1)]], [[out]]);
  return [...out];
}

test('a track that waits while the strength changes starts at the new one, with no way to it', () => {
  const start = 10 * BLOCK;
  const processorOptions = { beats: [], start: start / RATE, from: 0, depth: 0.3 };
  const modulator = new make({ processorOptions });
  play(modulator, 0);
  modulator.port.onmessage({ data: { depth: 0.75 } });
  expect(play(modulator, start - BLOCK)).toEqual(Array(BLOCK).fill(0));

  play(modulator, start).forEach((gain, i) => {
    expect(gain).toBeCloseTo(gainAt([], i / RATE, 0.75), 6);
  });
  // While it plays there is a way: 20 ms are much longer than a block.
  modulator.port.onmessage({ data: { depth: 0 } });
  const [first = NaN] = play(modulator, start + 12 * BLOCK);
  expect(first).toBeCloseTo(gainAt([], (12 * BLOCK) / RATE, 0.75), 2);
});

test('the pulse goes on when the browser’s count of the samples stands still for some blocks', () => {
  const modulator = new make({ processorOptions: { beats: [], start: 0, from: 0, depth: 0.75 } });
  const counts = [0, 1, 1, 1, 4, 5].map((block) => block * BLOCK);
  counts
    .flatMap((count) => play(modulator, count))
    .forEach((gain, i) => {
      expect(gain).toBeCloseTo(gainAt([], i / RATE, 0.75), 6);
    });
});

test('a track that starts inside its audio has its pulse on the beats there', () => {
  const beats = [44.2, 44.9, 45.31, 45.33, 46.2];
  const start = 3 * BLOCK;
  const processorOptions = { beats, start: start / RATE, from: 45, depth: 0.75 };
  const modulator = new make({ processorOptions });
  for (let block = 0; block < 3; block++) play(modulator, block * BLOCK);
  const gains = Array.from({ length: 400 }, (_, i) => play(modulator, start + i * BLOCK)).flat();
  gains.forEach((gain, i) => {
    expect(gain).toBeCloseTo(gainAt(beats, 45 + i / RATE, 0.75), 5);
  });
});
