/** Saves one value after another, so that quick changes cannot overtake each other on their way: the last one counts. */
export class InTurn<T> {
  private going = false;
  private waiting: [T] | undefined;

  constructor(
    private readonly what: string,
    private readonly send: (value: T) => Promise<void>,
  ) {}

  async save(value: T) {
    this.waiting = [value];
    if (this.going) return;
    this.going = true;
    while (this.waiting) {
      const [next]: [T] = this.waiting;
      this.waiting = undefined;
      try {
        await this.send(next);
      } catch (error) {
        // It holds until the app is started again.
        console.error(`${this.what} was not saved`, error);
      }
    }
    this.going = false;
  }
}
