import { ease, SILENT_IN } from './ease';
import { addModulator } from './voice';

/** What the slider's 0 to 100 does to the gain. Squared, a step sounds about as large anywhere on it. */
const gainOf = (volume: number) => (volume / 100) ** 2;

/**
 * Where all tracks sound. Its time is the player's clock: it goes on in the background, where a page's own timers are
 * slow, and it stands still while the player is paused, and with it each track, its pulse and its fades.
 */
export class Output {
  readonly context = new AudioContext({ latencyHint: 'playback' });
  /** What a track is connected to. Pause brings it to 0. */
  readonly input = new GainNode(this.context, { gain: 0 });
  private readonly volume: GainNode;
  private presses = 0;
  private modulator: Promise<void> | undefined;
  private tries = 0;
  /** It has started, and was not paused since. */
  private isOn = false;

  /**
   * `onStopped` is called when the browser stops the sound by itself: the computer goes to sleep, for example. `onRunning`
   * whenever its time begins to go on, or stands still, whatever the reason.
   */
  constructor(
    volume: number,
    private readonly onStopped: () => void,
    onRunning: (isRunning: boolean) => void,
  ) {
    this.volume = new GainNode(this.context, { gain: gainOf(volume) });
    this.input.connect(this.volume).connect(this.context.destination);
    this.context.onstatechange = () => {
      const isRunning = this.context.state === 'running';
      onRunning(isRunning);
      if (this.isOn && !isRunning) this.stopped();
    };
  }

  /** Before the first `Voice`. After a failure it tries again. */
  ready(): Promise<void> {
    this.modulator ??= addModulator(this.context, this.tries++).catch((error: unknown) => {
      this.modulator = undefined;
      throw error;
    });
    return this.modulator;
  }

  play() {
    const press = ++this.presses;
    // Not on before that: the browser may still have to say that the last Pause has stopped it.
    void this.context.resume().then(
      () => {
        if (press === this.presses) this.isOn = true;
      },
      () => {
        if (press === this.presses) this.stopped();
      },
    );
    ease(this.input, 1);
  }

  /** The browser may also go on by itself later. It is paused then: nothing is heard, and it stops again. */
  private stopped() {
    this.input.gain.setValueAtTime(0, this.context.currentTime);
    this.pause();
    this.onStopped();
  }

  /** At once, or fading out over `seconds`. */
  pause(seconds = SILENT_IN) {
    const press = ++this.presses;
    this.isOn = false;
    ease(this.input, 0, seconds);
    this.at(this.context.currentTime + seconds, () => {
      if (press === this.presses) void this.context.suspend();
    });
  }

  setVolume(volume: number) {
    ease(this.volume, gainOf(volume));
  }

  /** Calls `then` when the time of the context has come to `time`, never before it. What it gives back calls it off. */
  at(time: number, then: () => void): () => void {
    // A source without a sound: the browser says when it ends.
    const timer = new ConstantSourceNode(this.context, { offset: 0 });
    timer.connect(this.context.destination);
    timer.onended = () => {
      timer.disconnect();
      then();
    };
    timer.start();
    timer.stop(time);
    return () => {
      timer.onended = null;
      timer.stop();
      timer.disconnect();
    };
  }
}
