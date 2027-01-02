/** So many large ones there are as a rule: what sounds and what comes next, or what fades out and what fades in. */
const MOST = 2;
/** So many there are while somebody waits for one that is none of those two. Never more. */
const WITH_WANTED = MOST + 1;

interface Load<T> {
  promise: Promise<T>;
  isSmall: boolean;
  /** Once there is a place for it. */
  begin: () => void;
  /** Before that it never begins then. */
  callOff: () => void;
}

/**
 * The tracks that are in memory, or on their way there. A decoded one of 5 minutes takes about 115 MB, so a third large
 * one is loaded only once one of two is let go of. But the one that is to sound now does not wait for that.
 */
export class Shelf<T> {
  /** The most important one first. Of those that wait for a place, the first one gets it. */
  private readonly loads = new Map<string, Load<T>>();
  /** Those that have a place. One that was called off has it until it has ended: decoding cannot be stopped. */
  private readonly placed = new Set<Load<T>>();
  private wanted: string | undefined;

  /** A small one, as `isSmall` tells of it, takes so little that it needs no place. */
  constructor(
    private readonly load: (id: string, signal: AbortSignal) => Promise<T>,
    private readonly isSmall: (id: string) => boolean,
  ) {}

  /** To be asked after `keep`, and not before: that may call off what was given until then. */
  get(id: string): Promise<T> {
    const load = this.loads.get(id) ?? this.make(id);
    this.loads.set(id, load);
    this.letIn();
    return load.promise;
  }

  private make(id: string): Load<T> {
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
    return load;
  }

  /**
   * Lets go of all but these. Those that sound have their places until they are over, whatever else there is. The first
   * of those that are needed is the one that is to sound now: it comes at once, and may be a third one. The ones after it
   * only have what is left of two places.
   */
  keep(sounding: ReadonlySet<string>, needed: readonly string[]) {
    const before = new Map(this.loads);
    this.loads.clear();
    [this.wanted] = needed;
    let large = 0;
    for (const id of new Set([...sounding, ...needed])) {
      const isWanted = id === this.wanted;
      const load = before.get(id) ?? (isWanted ? this.make(id) : undefined);
      const isSmall = load?.isSmall ?? this.isSmall(id);
      const hasPlace = isSmall || large < MOST || sounding.has(id) || isWanted;
      if (!isSmall) large++;
      if (!load || (!hasPlace && this.placed.has(load))) continue;
      this.loads.set(id, load);
      before.delete(id);
    }
    for (const load of before.values()) load.callOff();
    this.letIn();
  }

  /**
   * The next one does not begin in here. Until a request is answered, Chrome keeps the calls that led to it, each with its
   * object: this load would stay in memory with its track, as a third one, until all of the next one has come.
   */
  private leave(load: Load<T>) {
    this.placed.delete(load);
    queueMicrotask(() => {
      this.letIn();
    });
  }

  private letIn() {
    for (const [id, load] of this.loads) {
      if (this.placed.has(load)) continue;
      const large = [...this.placed].filter(({ isSmall }) => !isSmall).length;
      if (load.isSmall || large < (id === this.wanted ? WITH_WANTED : MOST)) load.begin();
    }
  }
}
