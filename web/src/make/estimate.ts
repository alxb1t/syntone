/** What a batch will take and cost, by the formula of `docs/design/spec.md`, section 6.4. */

import type { Offer } from '../session/api';
import { toCent } from '../session/words';

/** Dollars, and dollars an hour: what the operator starts from. */
export const LIMIT = 0.25;
export const HIGHEST_PRICE = 0.3;

export const SETUP_MINUTES = 5;
const LENGTH_MADE_IN_A_MINUTE = 300; // seconds

export function estimate(batch: { length: number; count: number }[], price: number) {
  const length = batch.reduce((sum, asked) => sum + asked.length * asked.count, 0);
  const minutes = SETUP_MINUTES + length / LENGTH_MADE_IN_A_MINUTE;
  return {
    tracks: batch.reduce((sum, { count }) => sum + count, 0),
    minutes,
    cost: toCent((minutes / 60) * price),
  };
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
