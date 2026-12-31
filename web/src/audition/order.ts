import type { Guest, Playable } from '../player/guest';
import { SEEK, type Turn } from '../player/order';
import { type Audition, cardBefore, currentOf, nextNew, startOf } from './rule';

/** The page that it is the order of. */
interface Page {
  /** As it is now. */
  audition: () => Audition;
  /** The sound has gone on to this track by itself. */
  goneTo: (id: string) => void;
  /** What Next and Previous do there. */
  toNextNew: () => void;
  toCardBefore: () => void;
  /** The current track goes on from this place, in seconds. */
  seek: (from: number) => void;
}

const NONE: ReadonlySet<string> = new Set();

/** By which the player plays while the audition lasts: the current track of the page, and then the next new one. */
export class AuditionOrder implements Guest {
  private turn: Turn | undefined;
  private following: Turn | undefined;
  /** Those that could not be played since the last press. */
  private readonly silent = new Set<string>();

  constructor(private readonly page: Page) {}

  /** After a press: the current track of the page has another turn, from its start or from the place that was sought. */
  begin(from?: number) {
    this.silent.clear();
    this.following = undefined;
    const track = currentOf(this.page.audition());
    this.turn = track && this.turnOf(track.id);
    if (this.turn && from !== undefined) this.turn = { ...this.turn, from, fade: SEEK };
  }

  get current(): Turn | undefined {
    return this.turn && !this.silent.has(this.turn.id) ? this.turn : undefined;
  }

  get hasPrevious(): boolean {
    return cardBefore(this.page.audition()) !== undefined;
  }

  next(cannot = NONE): Turn | undefined {
    for (const id of cannot) this.silent.add(id);
    const audition = this.page.audition();
    const id = nextNew(audition, this.silent) ?? audition.current;
    if (id === undefined || this.silent.has(id)) this.following = undefined;
    else if (id !== this.following?.id) this.following = this.turnOf(id);
    return this.following;
  }

  /** From one that cannot be played it goes nowhere: that one is on the page, and the next press of Play tries it again. */
  forward() {
    if (this.turn && this.silent.delete(this.turn.id)) {
      this.turn = { ...this.turn };
      return;
    }
    const next = this.next();
    if (!next) return;
    this.turn = next;
    this.following = undefined;
    this.page.goneTo(next.id);
  }

  passOver(cannot: ReadonlySet<string>) {
    for (const id of cannot) this.silent.add(id);
  }

  track(id: string): Playable | undefined {
    const track = this.page.audition().tracks.find((track) => track.id === id);
    return track && { ...track, liked: track.verdict === 'liked' };
  }

  toNext() {
    this.page.toNextNew();
  }

  toPrevious() {
    this.page.toCardBefore();
  }

  seek(from: number) {
    this.page.seek(from);
  }

  private turnOf(id: string): Turn {
    const track = this.page.audition().tracks.find((track) => track.id === id);
    return { id, from: track ? startOf(track) : 0 };
  }
}
