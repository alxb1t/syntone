import type { Batch, Preset } from '../session/api';
import { dollars, tracks } from '../session/words';
import type { Choice, OwnPrompt } from './choice';
import { type Cost, dearest, estimate, needed } from './estimate';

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

/** Why these tracks cannot be made. `most` is the greatest batch that the server takes. */
export function wrongIn(parts: Part[], most: number): string | null {
  if (parts.length === 0) return 'Tick a preset, or add a prompt, to make tracks of it.';
  const empty = parts.find(({ asked }) => !asked.prompt.trim());
  if (empty) return `The prompt of ${empty.name} is empty.`;
  const count = parts.reduce((sum, { asked }) => sum + asked.count, 0);
  return count > most
    ? `A batch has at most ${tracks(most)}: this one has ${String(count)}.`
    : null;
}

/** That the session would not come to its end within the limit on the GPU of the estimate, or on another one that may be
 * taken. */
export function overLimit(
  batch: { length: number; count: number }[],
  limit: number,
  offer: Cost | undefined,
  others: Cost[] = [],
): string | null {
  if (!offer) return null;
  const { cost } = estimate(batch, offer.price);
  if (cost > limit) {
    return `The estimate, ${dollars(cost)}, is over the limit of ${dollars(limit)}.`;
  }
  const least = needed(batch, offer);
  if (least > limit) {
    return (
      `${withAll(offer)}, at ${dollars(offer.price)} an hour, ` +
      `this batch needs a limit of ${dollars(least)}.`
    );
  }
  const dear = dearest(offer, others);
  const most = needed(batch, dear);
  if (most <= limit) return null;
  return (
    `The highest price also lets in a GPU at ${dollars(dear.price)} an hour. ` +
    `${withAll(dear)}, this batch needs a limit of ${dollars(most)} there.`
  );
}

/** What the limit has to pay for beside the estimate. */
const withAll = ({ kept }: Cost) => `With ${kept ? 'a slow start and ' : ''}the release`;
