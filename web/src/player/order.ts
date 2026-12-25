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
  /** What it chooses from. */
  tracks: readonly string[] = [];
  /** The turns so far, and those ahead that are already known: the next one, and after going back some more. */
  private readonly turns: Turn[] = [];
  private at = -1;
  /** Those chosen since the last reshuffle. */
  private readonly round = new Set<string>();
  private goingBack = false;

  constructor(private readonly random: () => number = Math.random) {}

  get current(): Turn | undefined {
    return this.turns[this.at];
  }

  get hasPrevious(): boolean {
    return this.at > 0;
  }

  /** The one after the current one. It stays the same until its turn has come or it cannot be played. */
  next(cannot = NONE): Turn | undefined {
    for (;;) {
      const ahead = this.turns[this.at + 1];
      if (!ahead) break;
      if (!cannot.has(ahead.id)) return ahead;
      this.turns.splice(this.at + 1, 1);
    }
    const id = this.choose(cannot);
    if (id === undefined) return undefined;
    this.round.add(id);
    const turn = { id };
    this.turns.push(turn);
    return turn;
  }

  /** False when there is none to go to. */
  forward(cannot = NONE): boolean {
    if (!this.next(cannot)) return false;
    this.at++;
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
    this.at--;
    return (this.goingBack && this.at >= 0) || this.forward(cannot);
  }

  private choose(cannot: ReadonlySet<string>): string | undefined {
    const able = this.tracks.filter((id) => !cannot.has(id));
    const others = able.filter((id) => id !== this.current?.id);
    const from = others.length > 0 ? others : able;
    let left = from.filter((id) => !this.round.has(id));
    if (left.length === 0) {
      this.round.clear();
      left = from;
    }
    return left[Math.floor(this.random() * left.length)];
  }
}
