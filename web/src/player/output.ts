import { addModulator } from './voice';

/** The gain follows with this time constant, in seconds: quick, and still without a click. */
const EASE = 0.01;
/** After so many time constants it is silent, or as good as. */
const QUIET = 6;

/** What the slider's 0 to 100 does to the gain. Squared, a step sounds about as large anywhere on it. */
const gainOf = (volume: number) => (volume / 100) ** 2;

/**
 * Where all tracks sound. Its time is the player's clock: it goes on in the background, where a page's own timers are
 * slow, and it stands still while the player is paused, and with it each track, its pulse and its fades.
 */
export class Output {
  readonly context = new AudioContext({ latencyHint: 'playback' });
  /** Before the first `Voice`. */
  readonly ready = addModulator(this.context);
  /** What a track is connected to. Pause brings it to 0. */
  readonly input = new GainNode(this.context, { gain: 0 });
  private readonly volume: GainNode;
  private presses = 0;

  constructor(volume: number) {
    this.volume = new GainNode(this.context, { gain: gainOf(volume) });
    this.input.connect(this.volume).connect(this.context.destination);
  }

  play() {
    this.presses++;
    void this.context.resume();
    this.ease(this.input, 1);
  }

  /** At once, or fading out over `seconds`. */
  pause(seconds = QUIET * EASE) {
    const press = ++this.presses;
    this.ease(this.input, 0, seconds / QUIET);
    this.at(this.context.currentTime + seconds, () => {
      if (press === this.presses) void this.context.suspend();
    });
  }

  setVolume(volume: number) {
    this.ease(this.volume, gainOf(volume));
  }

  /** Calls `then` when the time of the context has come to `time`, never before it. */
  at(time: number, then: () => void) {
    // A source without a sound: the browser says when it ends.
    const timer = new ConstantSourceNode(this.context, { offset: 0 });
    timer.connect(this.context.destination);
    timer.onended = () => {
      timer.disconnect();
      then();
    };
    timer.start();
    timer.stop(time);
  }

  /** From where the gain is now, also when it is still on its way to somewhere else. */
  private ease({ gain }: GainNode, to: number, timeConstant = EASE) {
    gain.setTargetAtTime(to, this.context.currentTime, timeConstant);
  }
}
