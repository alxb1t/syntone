/** Saves one value after another, so that quick changes cannot overtake each other on their way: the last one counts. */
export class InTurn<T> {
  private going = false;
  private waiting: [T] | undefined;
  /** The last value could not be saved, and is not on its way again. */
  isRefused = false;

  constructor(
    private readonly what: string,
    private readonly send: (value: T) => Promise<void>,
    /** The last value could not be saved. */
    private readonly refused: () => void,
  ) {}

  async save(value: T) {
    this.waiting = [value];
    if (this.going) return;
    this.going = true;
    while (this.waiting) {
      const [next]: [T] = this.waiting;
      this.waiting = undefined;
      this.isRefused = false;
      try {
        await this.send(next);
      } catch (error) {
        console.error(`${this.what} was not saved`, error);
        this.isRefused = true;
      }
    }
    this.going = false;
    if (this.isRefused) this.refused();
  }
}
