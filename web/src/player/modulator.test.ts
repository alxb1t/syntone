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
  const processorOptions = { beats: [], start: start / RATE, depth: 0.3 };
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
