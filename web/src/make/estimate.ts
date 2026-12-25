/** What a batch will take and cost, by the formula of `docs/design/spec.md`, section 6.4. */

import type { Offer } from '../session/api';
import { toCent } from '../session/words';
import { inMinutes } from './numbers';

export const SETUP_MINUTES = 5;
export const LENGTH_MADE_IN_A_MINUTE = 300; // seconds

// What the estimate leaves out, as the design has it, and the limit has to pay for too.
const COPIED_IN_A_MINUTE = 1800; // seconds of music: 10 seconds for a track of 5 minutes
const RELEASE_MINUTES = 70 / 60; // so long before the limit the server ends it: RELEASE_TAKES in src/syntone/runner.py

export function estimate(batch: { length: number; count: number }[], price: number) {
  const length = batch.reduce((sum, asked) => sum + asked.length * asked.count, 0);
  const minutes = SETUP_MINUTES + length / LENGTH_MADE_IN_A_MINUTE;
  return {
    tracks: batch.reduce((sum, { count }) => sum + count, 0),
    minutes,
    cost: toCent((minutes / 60) * price),
  };
}

/** What a GPU costs, and how long a limit lets it run. */
export type Cost = Pick<Offer, 'price' | 'beside' | 'kept'>;

/** The lowest limit, in dollars, with which each track is made and copied before the session is ended. */
export function needed(batch: { length: number; count: number }[], gpu: Cost): number {
  const copying = batch.reduce((sum, asked) => sum + asked.length * asked.count, 0);
  const { minutes } = estimate(batch, gpu.price);
  const paid = gpu.kept / 60 + minutes + copying / COPIED_IN_A_MINUTE + RELEASE_MINUTES;
  return toCent((paid / 60) * (gpu.price + gpu.beside));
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

/** After how many minutes the limit ends a session, as `Offer` in src/syntone/gpu/__init__.py has it. */
export function limitMinutes(limit: number, { price, beside, kept }: Cost): number {
  return Math.round((limit / (price + beside)) * 60 - kept / 60);
}

/** The GPU that will most likely be rented; `offers` are in the order in which they are tried. */
export function offerFor(offers: Offer[], highestPrice: number): Offer | undefined {
  const fitting = upTo(offers, highestPrice);
  return fitting.find((offer) => offer.in_stock) ?? fitting[0];
}

/** Those of which any may be rented. */
export const upTo = (offers: Offer[], highestPrice: number) =>
  offers.filter(({ price }) => price <= highestPrice);

/** The one that says how long a limit lasts: it has to hold for whichever is rented. */
export const dearest = <Gpu extends Cost>(gpu: Gpu, others: Gpu[]): Gpu =>
  others.reduce((most, other) => (other.price > most.price ? other : most), gpu);

export function cheapest(offers: Offer[]): Offer | undefined {
  return offers.toSorted((one, other) => one.price - other.price)[0];
}
