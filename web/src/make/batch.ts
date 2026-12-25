import type { Batch, Preset } from '../session/api';
import { dollars } from '../session/words';
import type { Choice, OwnPrompt } from './choice';
import type { estimate } from './estimate';

/** The tracks of one preset, or of one own prompt. */
export interface Part {
  name: string;
  /** Its prompt is another one than the preset's, for this run. */
  edited: boolean;
  asked: Batch['tracks'][number];
}

/** What is in the batch, in the order of the page. */
export function partsOf(presets: Preset[], { counts, edits, own }: Choice): Part[] {
  const ticked = presets.flatMap(({ name, ...preset }) => {
    const count = counts.get(name);
    if (!count) return [];
    const edit = edits.get(name);
    const prompt = edit ?? preset.prompt;
    return [
      { name, edited: edit !== undefined, asked: { preset: name, ...preset, prompt, count } },
    ];
  });
  const added = own.map(({ id, ...asked }) => ({
    name: ownName({ id }),
    edited: false,
    asked: { preset: null, ...asked },
  }));
  return [...ticked, ...added];
}

export const ownName = ({ id }: Pick<OwnPrompt, 'id'>) => `New prompt ${String(id)}`;

/** Why these tracks cannot be made. */
export function wrongIn(parts: Part[]): string | null {
  if (parts.length === 0) return 'Tick a preset, or add a prompt, to make tracks of it.';
  const empty = parts.find(({ asked }) => !asked.prompt.trim());
  return empty ? `The prompt of ${empty.name} is empty.` : null;
}

/** That the session would not come to its end. */
export function overLimit({ cost }: ReturnType<typeof estimate>, limit: number): string | null {
  if (cost <= limit) return null;
  return `The estimate, ${dollars(cost)}, is over the limit of ${dollars(limit)}.`;
}
