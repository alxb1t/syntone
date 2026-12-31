/** The numbers that are typed on Make. The server has the same bounds, in `src/syntone/server/make.py`. */

/** What a field starts from and how its arrows go: dollars, or dollars an hour. */
export const LEAST_AMOUNT = 0.05;
export const LIMIT = '0.25';
export const HIGHEST_PRICE = '0.30';

export const TEMPO = { least: 40, most: 180 }; // beats a minute
export const MINUTES = { least: 1, most: 10 };
export const MOST_TRACKS = 5; // of one prompt; the control `Count` ends there

/** The dollars that were typed, in whole cents and never more; nothing when they are no amount to spend. */
export function amount(typed: string): number | null {
  const cents = Math.floor(Number(typed) * 100 + 1e-6);
  return Number.isFinite(cents) && cents >= LEAST_AMOUNT * 100 ? cents / 100 : null;
}

export const tempo = (typed: string) => within(typed, TEMPO);
export const minutes = (typed: string) => within(typed, MINUTES);

function within(typed: string, { least, most }: typeof TEMPO): number | null {
  const number = Number(typed);
  return number >= least && number <= most ? number : null;
}

/** What the provider calls a GPU, without its maker: `RTX A4500`, `L4`. */
export const shortName = (gpu: string) =>
  gpu.replace(/^NVIDIA (GeForce )?/, '').replace(/ (Generation|Blackwell)$/, '');

/** `5 min`, `1.4 min` */
export const inMinutes = (minutes: number) => `${String(Math.round(minutes * 10) / 10)} min`;
