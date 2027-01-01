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

interface Removal {
  /** Those that it hid. */
  turns: readonly Turn[];
  /** The one of them that was the current one. */
  current: Turn | undefined;
  /** `back` had led to that one. */
  cameBack: boolean;
  /** Which round it was. */
  round: number;
  /** The track was among the tracks again since. The next removal is another one then. */
  isOver: boolean;
}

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
  /** `back` has led to the current turn. */
  private cameBack = false;
  /** Turns of removed tracks. They keep their places among the others, for `putBack`, and every step passes them by. */
  private readonly hidden = new Set<Turn>();
  /** The last removal of each track, until it is put back. */
  private readonly removals = new Map<string, Removal>();
  /** Counts the rounds. */
  private rounds = 0;

  /** `chance` gives a place among so many. */
  constructor(private readonly chance = (of: number) => Math.floor(Math.random() * of)) {}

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
    for (const [id, removal] of this.removals) removal.isOver ||= tracks.includes(id);
    // One that was chosen to play again, since all had played, has to wait when there are others now that have not.
    const hasOthers = tracks.some((id) => !this.round.has(id));
    const isEarly = (turn: Turn) => turn === this.chosen && hasOthers && this.round.has(turn.id);
    const stays = (turn: Turn) =>
      this.hidden.has(turn) || (tracks.includes(turn.id) && !isEarly(turn));
    this.turns = this.turns.filter((turn, i) => i <= this.at || stays(turn));
  }

  get current(): Turn | undefined {
    return this.turns[this.at];
  }

  get hasPrevious(): boolean {
    return this.before >= 0;
  }

  /** The one after the current one. It stays the same until its turn has come or it cannot be played. */
  next(cannot = NONE): Turn | undefined {
    return this.turnAt(this.ahead, cannot);
  }

  /** When there is none to go to, none is current. */
  forward() {
    this.at = this.ahead;
    this.cameBack = false;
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
    if (this.current && !isCurrent) this.at++;
    this.turns.splice(this.at, isCurrent ? 1 : 0, { id });
    this.cameBack = false;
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
    this.at = this.before;
    this.cameBack = true;
    return true;
  }

  /** A new history begins, with the current turn as its first. */
  forget() {
    this.turns.splice(0, this.at);
    this.at = 0;
  }

  /** The current one is among those that cannot be played: on to another, back again if `back` has led to it. */
  passOver(cannot: ReadonlySet<string>) {
    this.turns.splice(this.at, 1);
    if (this.cameBack && this.back()) return;
    this.cameBack = false;
    this.fillPlace(cannot);
  }

  /**
   * The track is not played again, and going back passes it by, until it is put back. If it is the current one, the
   * next one is now. Nothing changes when it is removed already.
   */
  remove(id: string) {
    const { cameBack, rounds: round } = this;
    const current = this.current?.id === id ? this.current : undefined;
    const turns = this.turns.filter((turn) => turn.id === id && !this.hidden.has(turn));
    if (this.removals.get(id)?.isOver === false && turns.length === 0) return;
    this.removals.set(id, { turns, current, cameBack, round, isOver: false });
    if (current) this.cameBack = false;
    // One that was chosen and has not played leaves nothing behind.
    if (this.chosen?.id === id) this.turns = this.turns.filter((turn) => turn !== this.chosen);
    for (const turn of turns) this.hidden.add(turn);
    this.at = this.shownFrom(this.at);
    this.tracks = this.from.filter((other) => other !== id);
    this.fillPlace(NONE);
  }

  /**
   * The track was not to be removed the last time: the turns that went with it are where they were, and the current one
   * stays. When there is none, and this one was it, it is the current one again. It is chosen again once `tracks` has
   * it, to be set next.
   */
  putBack(id: string) {
    const removal = this.removals.get(id);
    if (!removal) return;
    this.removals.delete(id);
    for (const turn of removal.turns) this.hidden.delete(turn);
    if (removal.round !== this.rounds) this.round.delete(id); // a round that began without it is its round too
    const place = this.turns.findIndex((turn) => turn === removal.current);
    if (this.current || place < 0) return;
    this.at = place;
    this.cameBack = removal.cameBack;
  }

  /** The place of the turn before the current one; -1 when there is none. */
  private get before(): number {
    return this.turns.findLastIndex((turn, i) => i < this.at && !this.hidden.has(turn));
  }

  /** The place after the current one, or the empty one of the current one itself. */
  private get ahead(): number {
    return this.shownFrom(this.current ? this.at + 1 : this.at);
  }

  /** The first place from this one on whose track is not removed, or the empty one after all. */
  private shownFrom(place: number): number {
    const shown = this.turns.findIndex((turn, i) => i >= place && !this.hidden.has(turn));
    return shown < 0 ? this.turns.length : shown;
  }

  /** The current turn is the one that has its place now. If there is none yet, it is chosen. */
  private fillPlace(cannot: ReadonlySet<string>) {
    const turn = this.turnAt(this.at, cannot);
    // Not where it was looked for: those that cannot be played have left the row, and hidden ones may be there now.
    this.at = turn ? this.turns.indexOf(turn) : this.turns.length;
    if (!turn || turn !== this.chosen) return;
    this.chosen = undefined;
    // It is chosen a second time only when all have played: here begins the next round.
    if (this.round.has(turn.id)) {
      this.rounds++;
      for (const id of this.from) this.round.delete(id);
    }
    this.round.add(turn.id);
  }

  /** The turn at this place, chosen now when it is the first one that is not known. */
  private turnAt(place: number, cannot: ReadonlySet<string>): Turn | undefined {
    for (;;) {
      const known = this.turns[this.shownFrom(place)];
      if (!known) break;
      if (!cannot.has(known.id)) return known;
      this.round.add(known.id); // not again before the others
      this.turns.splice(this.turns.indexOf(known), 1);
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
    const last = this.turns.findLast((turn) => !this.hidden.has(turn));
    const others = able.filter((id) => id !== last?.id);
    const from = others.length > 0 ? others : able;
    const left = from.filter((id) => !this.round.has(id));
    const those = left.length > 0 ? left : from;
    return those.length > 0 ? those[this.chance(those.length)] : undefined;
  }
}
