import { ease, SILENT_IN } from './ease';
import type { Turn } from './order';
import modulatorUrl from './modulator.ts?worker&url';
import type { ModulatorOptions, ToModulator } from './modulator';

/**
 * Once for each audio context, before its first `Voice`. A file that could not be loaded is not asked for again by the
 * browser, so another try, counted in `tries`, needs another address.
 */
export function addModulator(context: BaseAudioContext, tries: number): Promise<void> {
  const address = new URL(modulatorUrl, location.href);
  if (tries > 0) address.searchParams.set('try', String(tries));
  return context.audioWorklet.addModule(address);
}

/** What it takes to play a track, in memory. */
export interface Loaded {
  audio: AudioBuffer;
  beats: readonly number[];
}

export interface VoiceOptions {
  /** What brings the track to the loudness all have. */
  gain: number;
  depth: number;
  /** The time of the audio context at which the track starts. It has to be still to come. */
  at: number;
  /** The place in its audio at which it starts, in seconds. */
  from: number;
  /** In seconds. */
  fadeIn: number;
}

const FADE = 4; // seconds, at the end of a track
/** So much of a track sounds at least, in seconds, also when it is to start at its very end. */
const SHORTEST = 1;
/** The audio thread may be so far ahead of the time that the page reads, in seconds. */
const AHEAD = 0.05;

/** Two of them, one up and one down, are as loud together as each alone: their powers add up to 1. */
const UP = Float32Array.from({ length: 257 }, (_, i) => Math.sin((Math.PI / 2) * (i / 256)));
const DOWN = UP.toReversed();

/**
 * One turn of a track that sounds, with its own pulse and its own fades: the audio ─▶ its modulator ─▶ its loudness
 * ─▶ the fade in ─▶ the fade at its end ─▶ the fade when it has to leave ─▶ the output. Each fade has a gain of its
 * own, so one that comes during another starts from the level that is there, and nothing jumps.
 */
export class Voice {
  /** When it starts. */
  readonly at: number;
  /** The place in its audio at which it starts, in seconds. */
  private readonly from: number;
  /** In seconds. */
  readonly fadeIn: number;
  /** The fade at its end: from when, and how long, both in seconds. The next track starts there. */
  readonly endsFrom: number;
  readonly fadeOut: number;
  private readonly context: BaseAudioContext;
  private readonly source: AudioBufferSourceNode;
  private readonly modulator: AudioWorkletNode;
  /** The gain that brings the track to the loudness all have. */
  private readonly level: GainNode;
  private readonly leaving: GainNode;
  private left = false;

  constructor(
    readonly turn: Turn,
    { audio, beats }: Loaded,
    { gain, depth, at, from, fadeIn }: VoiceOptions,
    output: AudioNode,
    private readonly onEnded: (voice: Voice) => void,
  ) {
    const { context } = output;
    this.context = context;
    this.at = at;
    this.from = Math.min(from, Math.max(0, audio.duration - SHORTEST));
    const length = audio.duration - this.from;
    // What is short has less than that: one fade has to be over before the other starts.
    const half = length / 2;
    this.fadeIn = Math.min(fadeIn, half);
    this.fadeOut = Math.min(FADE, half);
    this.endsFrom = at + length - this.fadeOut;

    this.source = new AudioBufferSourceNode(context, { buffer: audio });
    this.modulator = new AudioWorkletNode(context, 'modulator', {
      channelCount: 2,
      channelCountMode: 'explicit',
      outputChannelCount: [2],
      processorOptions: { beats, start: at, from: this.from, depth } satisfies ModulatorOptions,
    });
    // At 0 already before: the first sample may come just ahead of the fade, and would click.
    const starting = new GainNode(context, { gain: 0 });
    starting.gain.setValueCurveAtTime(UP, at, this.fadeIn);
    const ending = new GainNode(context);
    ending.gain.setValueCurveAtTime(DOWN, this.endsFrom, this.fadeOut);
    this.level = new GainNode(context, { gain });
    this.leaving = new GainNode(context);
    this.source
      .connect(this.modulator)
      .connect(this.level)
      .connect(starting)
      .connect(ending)
      .connect(this.leaving)
      .connect(output);
    this.source.onended = () => {
      this.drop();
    };
    this.source.start(at, this.from);
  }

  startsBy(time: number): boolean {
    return this.at <= time;
  }

  /** The place in its audio at this time of the audio context, in seconds. */
  placeAt(time: number): number {
    return this.from + Math.max(0, time - this.at);
  }

  setDepth(depth: number) {
    this.tell({ depth });
  }

  /** Fades out in this many seconds, from `at` on, which is still to come. One that has not started yet never does. */
  leave(at: number, seconds: number) {
    if (this.left) return;
    this.left = true;
    if (!this.startsBy(this.context.currentTime + AHEAD)) {
      this.drop();
    } else {
      this.leaving.gain.setValueCurveAtTime(DOWN, at, seconds);
      this.source.stop(at + seconds);
    }
  }

  /** Falls silent now, without a click, also in the middle of a fade. */
  hush() {
    this.left = true;
    const silent = this.context.currentTime + SILENT_IN;
    if (!this.startsBy(silent)) {
      this.drop();
    } else {
      ease(this.level, 0);
      this.source.stop(silent);
    }
  }

  /** Ends at once. That is a click, unless nothing is heard. */
  drop() {
    this.source.onended = null;
    this.source.stop();
    this.source.buffer = null; // while paused the browser would keep it
    this.tell('over');
    this.leaving.disconnect();
    this.onEnded(this);
  }

  private tell(message: ToModulator) {
    this.modulator.port.postMessage(message);
  }
}
