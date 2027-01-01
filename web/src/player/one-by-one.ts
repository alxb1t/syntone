/** Does one thing after another for each track, so that what is pressed cannot overtake on its way what was before it. */
export class OneByOne {
  private readonly last = new Map<string, Promise<unknown>>();

  /** At once when nothing is under way for the track. `what` has to see to its own errors. */
  do<T>(id: string, what: () => Promise<T>): Promise<T> {
    const before = this.last.get(id);
    const done = before ? before.then(what) : what();
    this.last.set(id, done);
    void done.then(() => {
      if (this.last.get(id) === done) this.last.delete(id);
    });
    return done;
  }
}
