/**
 * The pulse of one playing track. It runs in the browser's audio thread, as an `AudioWorklet`, so the page cannot
 * delay it; the build makes a file of its own of it. The rule is in `pulse.ts`.
 */

import { gainAt, SmoothDepth } from './pulse';

export interface ModulatorOptions {
  beats: readonly number[];
  /** The time of the audio context at which the track starts. */
  start: number;
  /** The place in its audio at which it starts, in seconds. */
  from: number;
  depth: number;
}

/** A change of depth while the track plays, or that the track is over. */
export type ToModulator = { depth: number } | 'over';

// What the audio thread has, and TypeScript's own types do not.
declare const currentFrame: number;
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: typeof Modulator): void;

class Modulator extends AudioWorkletProcessor {
  private readonly beats: readonly number[];
  private readonly start: number;
  private readonly offset: number;
  private readonly depth: SmoothDepth;
  /** The first sample of the next block. */
  private following = 0;
  private over = false;

  constructor({ processorOptions }: { processorOptions: ModulatorOptions }) {
    super();
    this.beats = processorOptions.beats;
    this.start = processorOptions.start;
    this.offset = processorOptions.from;
    this.depth = new SmoothDepth(processorOptions.depth, sampleRate);
    this.port.onmessage = ({ data }: MessageEvent<ToModulator>) => {
      if (data === 'over') this.over = true;
      else this.depth.target = data.depth;
    };
  }

  /** Called for each 128 samples. Once it gives false, the browser lets go of the processor. */
  process([input]: Float32Array[][], [output]: Float32Array[][]): boolean {
    const length = output?.[0]?.length ?? 0;
    // On a busy machine Chrome's `currentFrame` stands still for up to some 10 blocks, and is right again after them.
    const from = Math.max(currentFrame, this.following);
    this.following = from + length;
    // The next track waits here for minutes, and nothing of it is to be heard yet.
    if ((from + length) / sampleRate <= this.start) {
      this.depth.now = this.depth.target; // it starts at the depth that is set then
      return !this.over;
    }
    for (let i = 0; i < length; i++) {
      const time = (from + i) / sampleRate - this.start + this.offset;
      const gain = gainAt(this.beats, time, this.depth.next());
      // Before the track starts and after it ends, the input has no channel.
      output?.forEach((samples, channel) => {
        samples[i] = (input?.[channel]?.[i] ?? 0) * gain;
      });
    }
    return !this.over;
  }
}

registerProcessor('modulator', Modulator);
