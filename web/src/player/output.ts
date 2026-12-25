import { addModulator } from './voice';

/** The gain follows with this time constant, in seconds: quick, and still without a click. */
const EASE = 0.01;
/** By then it is silent, or as good as. */
const QUIET = 6 * EASE;

/**
 * Where all tracks sound. Its time is the player's clock: it goes on in the background, where a page's own timers are
 * slow, and it stands still while the player is paused, and with it each track, its pulse and its fades.
 */
export class Output {
  readonly context = new AudioContext({ latencyHint: 'playback' });
  /** Before the first `Voice`. */
  readonly ready = addModulator(this.context);
  /** What a track is connected to. */
  readonly input = new GainNode(this.context, { gain: 0 });
  private presses = 0;

  constructor() {
    this.input.connect(this.context.destination);
  }

  play() {
    this.presses++;
    void this.context.resume();
    this.easeTo(1);
  }

  pause() {
    const press = ++this.presses;
    this.easeTo(0);
    this.at(this.context.currentTime + QUIET, () => {
      if (press === this.presses) void this.context.suspend();
    });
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
  private easeTo(gain: number) {
    this.input.gain.setTargetAtTime(gain, this.context.currentTime, EASE);
  }
}
