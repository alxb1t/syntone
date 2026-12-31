import type { Track } from './library';
import type { Turn } from './order';

/** What the player asks of an order: which track plays, and which after it. */
export interface Turns {
  /** The same one until its turn is over. */
  readonly current: Turn | undefined;
  readonly hasPrevious: boolean;
  /** The one after the current one, and not one of those that `cannot` be played. */
  next(cannot?: ReadonlySet<string>): Turn | undefined;
  /** The current one is over. When none is current, one is chosen. */
  forward(): void;
  /** The current one is among those that cannot be played. */
  passOver(cannot: ReadonlySet<string>): void;
}

/** An order that takes the place of the music's for a while: that of an audition. */
export interface Guest extends Turns {
  /** What it knows of a track. It may have one that is not in the library. */
  track(id: string): Playable | undefined;
  /** Next and Previous were pressed. */
  toNext(): void;
  toPrevious(): void;
  /** Another place in the current track was asked for, in seconds from its start. */
  seek(from: number): void;
}

/** What it takes to play a track, and to show that it plays. */
export type Playable = Pick<
  Track,
  'id' | 'name' | 'category' | 'mood' | 'length' | 'loudness' | 'liked'
>;
