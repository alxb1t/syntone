/** One playing of a track. A track that plays again has another turn. */
export interface Turn {
  readonly id: string;
}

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
  /** Those chosen since the last reshuffle. */
  private readonly round = new Set<string>();
  private goingBack = false;

  constructor(private readonly random: () => number = Math.random) {}

  /** What it chooses from. */
  get tracks(): readonly string[] {
    return this.from;
  }

  /** The current turn and the history stay as they are. What is ahead stays only when it is among these. */
  set tracks(tracks: readonly string[]) {
    this.from = tracks;
    this.turns = this.turns.filter(({ id }, i) => i <= this.at || tracks.includes(id));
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

  /** False when there is none to go to. */
  forward(cannot = NONE): boolean {
    const { ahead } = this;
    if (!this.turnAt(ahead, cannot)) return false;
    this.at = ahead;
    this.goingBack = false;
    return true;
  }

  /** False when there is none to go to. */
  back(): boolean {
    if (!this.hasPrevious) return false;
    this.at--;
    this.goingBack = true;
    return true;
  }

  /** The current one is among those that cannot be played: on to another, the way it was going. */
  passOver(cannot: ReadonlySet<string>): boolean {
    this.turns.splice(this.at, 1);
    return (this.goingBack && this.back()) || this.fillPlace(cannot);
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

  /** The current turn was taken out, so the one ahead has its place, unless there was none yet. */
  private fillPlace(cannot: ReadonlySet<string>): boolean {
    this.goingBack = false;
    return this.turnAt(this.at, cannot) !== undefined;
  }

  /** The turn at this place, chosen now when it is the first one that is not known. */
  private turnAt(place: number, cannot: ReadonlySet<string>): Turn | undefined {
    for (;;) {
      const known = this.turns[place];
      if (!known) break;
      if (!cannot.has(known.id)) return known;
      this.turns.splice(place, 1);
    }
    const id = this.choose(cannot);
    if (id === undefined) return undefined;
    this.round.add(id);
    const turn = { id };
    this.turns.push(turn);
    return turn;
  }

  /** One for the end of the turns. */
  private choose(cannot: ReadonlySet<string>): string | undefined {
    const able = this.from.filter((id) => !cannot.has(id));
    const others = able.filter((id) => id !== this.turns.at(-1)?.id);
    const from = others.length > 0 ? others : able;
    let left = from.filter((id) => !this.round.has(id));
    if (left.length === 0) {
      this.round.clear();
      left = from;
    }
    return left[Math.floor(this.random() * left.length)];
  }
}
