/** What a batch will take and cost, by the formula of `docs/design/spec.md`, section 6.4. */

import type { Offer } from '../session/api';
import { toCent } from '../session/words';
import { inMinutes, LEAST_AMOUNT } from './numbers';

// As the first rental took, on 2026-12-31. The pretend GPU takes as long: PRACTICE in src/syntone/gpu/pretend.py.
export const SETUP_MINUTES = 6;
export const LENGTH_MADE_IN_A_MINUTE = 210; // seconds of music: 85 seconds for a track of 5 minutes
const COPIED_IN_A_MINUTE = 1800; // seconds of music: 10 seconds for a track of 5 minutes

// What the estimate leaves out, and the limit has to pay for too.
const RELEASE_MINUTES = 70 / 60; // so long before the limit the server ends it: RELEASE_TAKES in src/syntone/runner.py

// Whatever is asked for, the server takes no limit that leaves less time than one track of 5 minutes takes: SHORTEST in
// src/syntone/gpu/runpod/money.py.
const LEAST_LENGTH = 300; // seconds of music

/** To make so many seconds of music and to copy them. */
const minutesFor = (length: number) =>
  length / LENGTH_MADE_IN_A_MINUTE + length / COPIED_IN_A_MINUTE;

const lengthOf = (batch: { length: number; count: number }[]) =>
  batch.reduce((sum, asked) => sum + asked.length * asked.count, 0);

export function estimate(batch: { length: number; count: number }[], price: number) {
  const minutes = SETUP_MINUTES + minutesFor(lengthOf(batch));
  return {
    tracks: batch.reduce((sum, { count }) => sum + count, 0),
    minutes,
    cost: toCent((minutes / 60) * price),
  };
}

/** What a GPU costs, and how long a limit lets it run. */
export type Cost = Pick<Offer, 'price' | 'beside' | 'kept'>;

/**
 * The lowest limit, in dollars, with which each track is made and copied before the session is ended, and that the server
 * takes.
 */
export function needed(batch: { length: number; count: number }[], gpu: Cost): number {
  const minutes = SETUP_MINUTES + minutesFor(Math.max(lengthOf(batch), LEAST_LENGTH));
  const paid = gpu.kept / 60 + minutes + RELEASE_MINUTES;
  return toCent((paid / 60) * (gpu.price + gpu.beside));
}

/** The lowest limit that pays for the batch, of those that the arrows of its field lead to, in dollars. */
export function limitFor(batch: { length: number; count: number }[], gpu: Cost): number {
  const step = Math.round(LEAST_AMOUNT * 100);
  return (Math.ceil(Math.round(needed(batch, gpu) * 100) / step) * step) / 100;
}

/** `6 × about 1 min`: how long the making takes, without the set-up. */
export function making(batch: { length: number; count: number }[]): string {
  const { tracks, minutes } = estimate(batch, 0);
  const [first] = batch;
  if (!first || batch.some(({ length }) => length !== first.length)) {
    return `about ${String(Math.ceil(minutes - SETUP_MINUTES))} min`;
  }
  const each = Math.max(0.1, minutesFor(first.length));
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

/**
 * The highest price that lets this GPU in, in whole cents as it is said and typed, and the limit that the batch needs
 * on whichever is rented up to it.
 */
export function amountsFor(
  batch: { length: number; count: number }[],
  gpu: Offer,
  offers: Offer[],
) {
  const highestPrice = toCent(gpu.price);
  return { highestPrice, limit: limitFor(batch, dearest(gpu, upTo(offers, highestPrice))) };
}

/** The cheapest that is free now, when none up to the highest price is. */
export function freeButDearer(offers: Offer[], highestPrice: number): Offer | undefined {
  if (upTo(offers, highestPrice).some((offer) => offer.in_stock)) return undefined;
  return cheapest(offers.filter((offer) => offer.in_stock));
}

export function cheapest(offers: Offer[]): Offer | undefined {
  return offers.toSorted((one, other) => one.price - other.price)[0];
}
