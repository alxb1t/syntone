/**
 * Saves the likes, which are on screen before that. Of one track there is one save at a time, so that quick presses
 * cannot overtake each other on their way, and the last one counts.
 */
export class Likes {
  private readonly saves = new Map<string, { saved: boolean; wanted: boolean }>();

  constructor(
    private readonly send: (id: string, liked: boolean) => Promise<void>,
    /** The save failed, and this is what the server still has. */
    private readonly refused: (id: string, liked: boolean) => void,
  ) {}

  /** What is on screen while the server may not have it yet. Undefined when nothing of it is being saved. */
  unsaved(id: string): boolean | undefined {
    return this.saves.get(id)?.wanted;
  }

  async save(id: string, liked: boolean, before: boolean) {
    const going = this.saves.get(id);
    if (going) {
      going.wanted = liked;
      return;
    }
    const save = { saved: before, wanted: liked };
    this.saves.set(id, save);
    while (save.wanted !== save.saved) {
      const { wanted } = save;
      try {
        await this.send(id, wanted);
        save.saved = wanted;
      } catch (error) {
        console.error('The like was not saved', error);
        if (save.wanted !== wanted) continue;
        save.wanted = save.saved;
        this.refused(id, save.saved);
      }
    }
    this.saves.delete(id);
  }
}
