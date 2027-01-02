import { keep, kept } from './kept';
import { endsIn, goOn, isOver, type Sitting } from './sitting';

/** How often the sound is counted while it goes on, in milliseconds. No second may stay on the clock twice as long. */
const COUNT = 250;
/** So many seconds of sound are counted before they are kept: what is lost when the browser is killed. */
const KEEP = 5;
/** In milliseconds. While the computer sleeps the timers stand still, so the end of a sitting is not waited for in one. */
const LONGEST_WAIT = 60_000;

const isSitting = (value: unknown): value is Sitting => {
  const { played, last } = (value ?? {}) as Partial<Sitting>;
  return Number.isFinite(played) && Number.isFinite(last);
};

/**
 * The sitting as it goes by, which the browser keeps. It has the one timer of the player, and that runs only while there
 * is something to count, or a sitting that has yet to end.
 */
export class SessionClock {
  private sitting = goOn(kept('sitting', isSitting) ?? { played: 0, last: 0 }, Date.now());
  /** So many seconds of it are not kept yet. */
  private unkept = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** `count` adds what has sounded since the last call, which may be nothing. */
  constructor(private readonly count: () => void) {}

  /** In seconds. */
  get played(): number {
    return this.sitting.played;
  }

  /** After so many more seconds of sound, which end now. True when another sitting has begun. */
  add(sounded: number): boolean {
    const now = Date.now();
    const isOther = isOver(this.sitting, now, sounded);
    this.sitting = goOn(this.sitting, now, sounded);
    this.unkept += sounded;
    if (this.unkept >= KEEP) this.keep();
    return isOther;
  }

  /** For as long as the page is open. What it gives back ends that. */
  start(): () => void {
    const onLeave = () => {
      this.count();
      this.keep();
    };
    window.addEventListener('pagehide', onLeave);
    this.waitForEnd();
    return () => {
      window.removeEventListener('pagehide', onLeave);
      clearInterval(this.timer);
    };
  }

  /** The sound goes on from now, or it has stopped. */
  run(isRunning: boolean) {
    this.count();
    clearInterval(this.timer);
    if (isRunning) {
      this.timer = setInterval(this.count, COUNT);
    } else {
      this.keep();
      this.waitForEnd();
    }
  }

  /** Another page of the app may be the one that sounds: what this one has kept already it does not write over that. */
  private keep() {
    if (this.unkept > 0) keep('sitting', this.sitting);
    this.unkept = 0;
  }

  /** After its end the clock shows 0, also when nobody presses Play. */
  private waitForEnd() {
    if (this.sitting.played === 0) return;
    const time = Math.min(endsIn(this.sitting, Date.now()), LONGEST_WAIT);
    this.timer = setTimeout(() => {
      this.count();
      this.waitForEnd();
    }, time);
  }
}
