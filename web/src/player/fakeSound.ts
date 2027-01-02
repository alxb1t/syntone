/**
 * For tests: the output and the voices of the player, without a sound. A test gives both in the place of the real ones,
 * with `vi.mock`, and has the time of the audio pass.
 */

import type { Output as RealOutput } from './output';
import type { Loaded, Voice as RealVoice, VoiceOptions } from './voice';

/** The last one that a player has made. */
export let output: Output;
/** Those that it sounds, and those that wait for their time. */
export let voices: Voice[] = [];

export class Output implements Pick<RealOutput, 'ready' | 'play' | 'pause' | 'setVolume' | 'at'> {
  readonly context = { currentTime: 0, state: 'suspended', decodeAudioData: decode };
  readonly input = {};

  constructor(
    _volume: number,
    _onStopped: () => void,
    private readonly onRunning: (isRunning: boolean) => void,
  ) {
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- for the test
    output = this;
    voices = [];
  }

  /** The browser says that the sound goes on, or has stopped: not before the test does, though it was asked for. */
  runs(isRunning: boolean) {
    this.context.state = isRunning ? 'running' : 'suspended';
    this.onRunning(isRunning);
  }

  readonly ready = () => Promise.resolve();
  readonly play = () => undefined;
  readonly pause = () => undefined;
  readonly setVolume = () => undefined;
  readonly at = () => () => undefined;
}

/** In seconds. */
const LENGTH = 300;
const decode = () => Promise.resolve({ duration: LENGTH });

export class Voice implements Pick<RealVoice, 'at' | 'placeAt'> {
  readonly at: number;
  readonly endsFrom: number;
  readonly fadeIn = 1;
  readonly fadeOut = 4;

  constructor(
    readonly turn: RealVoice['turn'],
    _loaded: Loaded,
    private readonly options: VoiceOptions,
    _output: unknown,
    private readonly onEnded: (voice: Voice) => void,
  ) {
    this.at = options.at;
    this.endsFrom = options.at + LENGTH - options.from - this.fadeOut;
    voices.push(this);
  }

  readonly startsBy = (time: number) => this.at <= time;
  readonly placeAt = (time: number) => this.options.from + Math.max(0, time - this.at);
  readonly setDepth = () => undefined;
  /** It fades out, and is over when the test drops it. */
  readonly leave = () => undefined;
  readonly drop = () => {
    voices = voices.filter((voice) => voice !== this);
    this.onEnded(this);
  };
  readonly hush = this.drop;
}
