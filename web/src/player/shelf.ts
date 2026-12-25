interface Load<T> {
  promise: Promise<T>;
  off: AbortController;
}

/** The tracks that are in memory, or on their way there. A decoded one of 5 minutes takes about 115 MB. */
export class Shelf<T> {
  private readonly loads = new Map<string, Load<T>>();

  constructor(private readonly load: (id: string, signal: AbortSignal) => Promise<T>) {}

  get(id: string): Promise<T> {
    const known = this.loads.get(id);
    if (known) return known.promise;
    const off = new AbortController();
    const promise = this.load(id, off.signal);
    const load = { promise, off };
    this.loads.set(id, load);
    promise.catch(() => {
      if (this.loads.get(id) === load) this.loads.delete(id); // the next time it may be there
    });
    return promise;
  }

  /** Lets go of all the others. */
  keep(ids: readonly string[]) {
    for (const [id, { off }] of this.loads) {
      if (ids.includes(id)) continue;
      this.loads.delete(id);
      off.abort();
    }
  }
}
