/** So many large ones there are at most: what sounds and what comes next, or what fades out and what fades in. */
const MOST = 2;

interface Load<T> {
  promise: Promise<T>;
  isSmall: boolean;
  /** Once there is a place for it. */
  begin: () => void;
  /** Before that it never begins then. */
  callOff: () => void;
}

/**
 * The tracks that are in memory, or on their way there. A decoded one of 5 minutes takes about 115 MB, so there are
 * never more than two large ones: a third one is loaded only once one of the two is let go of.
 */
export class Shelf<T> {
  /** The most important one first. Of those that wait for a place, the first one gets it. */
  private readonly loads = new Map<string, Load<T>>();
  /** Those that have a place. One that was called off has it until it has ended: decoding cannot be stopped. */
  private readonly placed = new Set<Load<T>>();

  /** A small one, as `isSmall` tells of it, takes so little that it needs no place. */
  constructor(
    private readonly load: (id: string, signal: AbortSignal) => Promise<T>,
    private readonly isSmall: (id: string) => boolean,
  ) {}

  get(id: string): Promise<T> {
    const known = this.loads.get(id);
    if (known) return known.promise;
    const { promise, resolve, reject } = Promise.withResolvers<T>();
    const off = new AbortController();
    let isOver = false;
    const load: Load<T> = {
      promise,
      isSmall: this.isSmall(id),
      begin: () => {
        this.placed.add(load);
        const isLetGo = () => this.loads.get(id) !== load;
        this.load(id, off.signal)
          .then(resolve, (error: unknown) => {
            if (!isLetGo()) this.loads.delete(id); // the next time it may be there
            reject(error);
          })
          .finally(() => {
            isOver = true;
            if (isLetGo()) this.leave(load);
          });
      },
      callOff: () => {
        off.abort();
        if (isOver) this.leave(load);
        else if (!this.placed.has(load)) reject(new Error('It is not wanted any more'));
      },
    };
    promise.catch(() => undefined); // nobody may wait for it any more
    this.loads.set(id, load);
    this.letIn();
    return promise;
  }

  /** Lets go of all but these, and of those of them that there is no place for. The most important one is the first. */
  keep(ids: readonly string[]) {
    const before = new Map(this.loads);
    this.loads.clear();
    let places = MOST;
    for (const id of new Set(ids)) {
      const load = before.get(id);
      const hasPlace = (load?.isSmall ?? this.isSmall(id)) || places-- > 0;
      if (!load || (!hasPlace && this.placed.has(load))) continue;
      this.loads.set(id, load);
      before.delete(id);
    }
    for (const load of before.values()) load.callOff();
    this.letIn();
  }

  private leave(load: Load<T>) {
    this.placed.delete(load);
    this.letIn();
  }

  private letIn() {
    for (const load of this.loads.values()) {
      if (this.placed.has(load)) continue;
      const large = [...this.placed].filter(({ isSmall }) => !isSmall).length;
      if (load.isSmall || large < MOST) load.begin();
    }
  }
}
