/** What a batch will take and cost, by the formula of `docs/design/spec.md`, section 6.4. */

import type { Offer } from '../session/api';
import { toCent } from '../session/words';
import { inMinutes } from './numbers';

export const SETUP_MINUTES = 5;
export const LENGTH_MADE_IN_A_MINUTE = 300; // seconds

export function estimate(batch: { length: number; count: number }[], price: number) {
  const length = batch.reduce((sum, asked) => sum + asked.length * asked.count, 0);
  const minutes = SETUP_MINUTES + length / LENGTH_MADE_IN_A_MINUTE;
  return {
    tracks: batch.reduce((sum, { count }) => sum + count, 0),
    minutes,
    cost: toCent((minutes / 60) * price),
  };
}

/** `6 × about 1 min`: how long the making takes, without the set-up. */
export function making(batch: { length: number; count: number }[]): string {
  const { tracks, minutes } = estimate(batch, 0);
  const [first] = batch;
  if (!first || batch.some(({ length }) => length !== first.length)) {
    return `about ${String(Math.ceil(minutes - SETUP_MINUTES))} min`;
  }
  const each = Math.max(0.1, first.length / LENGTH_MADE_IN_A_MINUTE);
  return `${String(tracks)} × about ${inMinutes(each)}`;
}

/** After how many minutes a session has spent its limit. */
export function limitMinutes(limit: number, price: number): number {
  return Math.round((limit / price) * 60);
}

/** The GPU that will most likely be rented; `offers` are in the order in which they are tried. */
export function offerFor(offers: Offer[], highestPrice: number): Offer | undefined {
  const fitting = offers.filter(({ price }) => price <= highestPrice);
  return fitting.find((offer) => offer.in_stock) ?? fitting[0];
}

export function cheapest(offers: Offer[]): Offer | undefined {
  return offers.toSorted((one, other) => one.price - other.price)[0];
}
