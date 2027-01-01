/** One playing of a track. A track that plays again has another turn. */
export interface Turn {
  readonly id: string;
  /** The place in the track at which it starts, in seconds. Left out, that is where the track begins. */
  readonly from?: number;
  /** The fade into it, in seconds, when it comes by a press: another one than after any press. */
  readonly fade?: number;
}

/** The fade from one place in a track to another, in seconds. */
export const SEEK = 0.2;

const NONE: ReadonlySet<string> = new Set();

/**
 * Which track plays, which before and which after it: a shuffle without repeats until every track has played, then
 * another; and back through all that played in this sitting.
 */
export class Order {
  private from: readonly string[] = [];
  /** The turns so far, and those ahead that are already known: the next one, and after going back some more. */
  private turns: Turn[] = [];
  /** The place of the current turn. It is empty at the start, and when there is no track left. */
  private at = 0;
  /** Those that had a turn since the last reshuffle, also from other tracks than there are now. */
  private readonly round = new Set<string>();
  /** The last turn that was chosen, while it is still ahead. It is no part of the round before it has come. */
  private chosen: Turn | undefined;
  private goingBack = false;

  constructor(private readonly random: () => number = Math.random) {}

  /** What it chooses from. */
  get tracks(): readonly string[] {
    return this.from;
  }

  /**
   * The current turn and the history stay as they are. What is ahead stays when it is among these, also the turns that
   * come again after going back; only the last one, chosen but never played, may give way to a track that is new.
   */
  set tracks(tracks: readonly string[]) {
    this.from = tracks;
    // One that was chosen to play again, since all had played, has to wait when there are others now that have not.
    const hasOthers = tracks.some((id) => !this.round.has(id));
    const isEarly = (turn: Turn) => turn === this.chosen && hasOthers && this.round.has(turn.id);
    const stays = (turn: Turn) => tracks.includes(turn.id) && !isEarly(turn);
    this.turns = this.turns.filter((turn, i) => i <= this.at || stays(turn));
  }

  get current(): Turn | undefined {
    return this.turns[this.at];
  }

  get hasPrevious(): boolean {
    return this.at > 0;
  }

  /** The one after the current one. It stays the same until its turn has come or it cannot be played. */
  next(cannot = NONE): Turn | undefined {
    return this.turnAt(this.ahead, cannot);
  }

  /** When there is none to go to, none is current. */
  forward() {
    this.at = this.ahead;
    this.fillPlace(NONE);
  }

  /**
   * This track is the current one now, whether it is among the tracks or not. What was the next one still is, unless it
   * is this one, and going back leads to the track before. The current one itself begins a new turn.
   */
  put(id: string) {
    if (this.turns[this.ahead]?.id === id) {
      this.forward();
      return;
    }
    // Chosen, but not played yet: it plays now instead.
    if (this.chosen?.id === id) this.turns = this.turns.filter((turn) => turn !== this.chosen);
    const isCurrent = this.current?.id === id;
    if (!isCurrent) this.at = this.ahead;
    this.turns.splice(this.at, isCurrent ? 1 : 0, { id });
    this.goingBack = false;
    this.round.add(id);
  }

  /** The current track begins a new turn, to go on from another place. All others stay as they are. */
  again() {
    const { current } = this;
    if (current) this.turns.splice(this.at, 1, { id: current.id, fade: SEEK });
  }

  /** False when there is none to go to. */
  back(): boolean {
    if (!this.hasPrevious) return false;
    this.at--;
    this.goingBack = true;
    return true;
  }

  /** A new history begins, with the current turn as its first. */
  forget() {
    this.turns.splice(0, this.at);
    this.at = 0;
  }

  /** The current one is among those that cannot be played: on to another, the way it was going. */
  passOver(cannot: ReadonlySet<string>) {
    this.turns.splice(this.at, 1);
    if (!this.goingBack || !this.back()) this.fillPlace(cannot);
  }

  /** The track is never played again, and going back passes it by. If it is the current one, the next one is now. */
  remove(id: string) {
    const isOther = (turn: Turn) => turn.id !== id;
    this.at = this.turns.slice(0, this.at).filter(isOther).length;
    this.turns = this.turns.filter(isOther);
    this.tracks = this.from.filter((other) => other !== id);
    this.fillPlace(NONE);
  }

  /** The place after the current one, or the empty one of the current one itself. */
  private get ahead(): number {
    return this.current ? this.at + 1 : this.at;
  }

  /** The current turn is the one that has its place now. If there is none yet, it is chosen. */
  private fillPlace(cannot: ReadonlySet<string>) {
    this.goingBack = false;
    const turn = this.turnAt(this.at, cannot);
    if (!turn || turn !== this.chosen) return;
    this.chosen = undefined;
    // It is chosen a second time only when all have played: here begins the next round.
    if (this.round.has(turn.id)) for (const id of this.from) this.round.delete(id);
    this.round.add(turn.id);
  }

  /** The turn at this place, chosen now when it is the first one that is not known. */
  private turnAt(place: number, cannot: ReadonlySet<string>): Turn | undefined {
    for (;;) {
      const known = this.turns[place];
      if (!known) break;
      if (!cannot.has(known.id)) return known;
      this.round.add(known.id); // not again before the others
      this.turns.splice(place, 1);
    }
    const id = this.choose(cannot);
    if (id === undefined) return undefined;
    const turn = { id };
    this.chosen = turn;
    this.turns.push(turn);
    return turn;
  }

  /** One for the end of the turns. */
  private choose(cannot: ReadonlySet<string>): string | undefined {
    const able = this.from.filter((id) => !cannot.has(id));
    const others = able.filter((id) => id !== this.turns.at(-1)?.id);
    const from = others.length > 0 ? others : able;
    const left = from.filter((id) => !this.round.has(id));
    const those = left.length > 0 ? left : from;
    if (those.length === 0) return undefined;
    return those[Math.floor(this.random() * those.length)];
  }
}
