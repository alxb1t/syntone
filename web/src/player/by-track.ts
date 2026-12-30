/**
 * Saves one thing about each track, or about each mood, which is on screen before that. Of one there is one save at a
 * time, so that quick changes cannot overtake each other on their way, and the last one counts.
 */
export class ByTrack<T> {
  private readonly saves = new Map<string, { saved: T; wanted: T }>();

  constructor(
    private readonly what: string,
    private readonly send: (id: string, value: T) => Promise<void>,
    /** The save failed, and this is what the server still has. */
    private readonly refused: (id: string, value: T) => void,
  ) {}

  /** What is on screen while the server may not have it yet. Undefined when nothing of it is being saved. */
  unsaved(id: string): T | undefined {
    return this.saves.get(id)?.wanted;
  }

  async save(id: string, value: T, before: T) {
    const going = this.saves.get(id);
    if (going) {
      going.wanted = value;
      return;
    }
    const save = { saved: before, wanted: value };
    this.saves.set(id, save);
    while (save.wanted !== save.saved) {
      const { wanted } = save;
      try {
        await this.send(id, wanted);
        save.saved = wanted;
      } catch (error) {
        console.error(`${this.what} was not saved`, error);
        if (save.wanted !== wanted) continue;
        save.wanted = save.saved;
        this.refused(id, save.saved);
      }
    }
    this.saves.delete(id);
  }
}
