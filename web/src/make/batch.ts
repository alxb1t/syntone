import type { Batch, Offer, Preset } from '../session/api';
import { dollars } from '../session/words';
import type { Choice, OwnPrompt } from './choice';
import { estimate, needed } from './estimate';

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

/** That the session would not come to its end within the limit on the GPU of the estimate, or on another one that may be
 * taken. */
export function overLimit(
  batch: { length: number; count: number }[],
  limit: number,
  offer: Offer | undefined,
  others: Offer[] = [],
): string | null {
  if (!offer) return null;
  const { cost } = estimate(batch, offer.price);
  if (cost > limit) {
    return `The estimate, ${dollars(cost)}, is over the limit of ${dollars(limit)}.`;
  }
  const least = needed(batch, offer.price);
  if (least > limit) {
    return (
      `With the copying and the release, at ${dollars(offer.price)} an hour, ` +
      `this batch needs a limit of ${dollars(least)}.`
    );
  }
  const dearest = Math.max(offer.price, ...others.map(({ price }) => price));
  const most = needed(batch, dearest);
  if (most <= limit) return null;
  return (
    `The highest price also lets in a GPU at ${dollars(dearest)} an hour. ` +
    `With the copying and the release, this batch needs a limit of ${dollars(most)} there.`
  );
}
