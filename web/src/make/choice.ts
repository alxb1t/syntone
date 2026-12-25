import { createContext, use } from 'react';

import type { Preset } from '../session/api';
import { HIGHEST_PRICE, LIMIT } from './numbers';

/** A prompt that is in the batch without a preset. */
export interface OwnPrompt extends Omit<Preset, 'name'> {
  id: number;
  count: number;
}

/** The new prompt as far as it is written. */
export interface Draft {
  prompt: string;
  /** The first ones, while nothing was chosen. */
  category?: string;
  mood?: string;
  tempo: string;
  minutes: string;
  count: number;
  save: boolean;
  name: string;
}

/** All that is chosen for the next batch. Numbers are kept as they are typed. */
export interface Choice {
  /** How many tracks of each ticked preset, by its name. */
  counts: ReadonlyMap<string, number>;
  /** The prompts that are edited for this run, by the name of the preset. */
  edits: ReadonlyMap<string, string>;
  own: OwnPrompt[];
  draft: Draft;
  /** The spend limit, in dollars. */
  limit: string;
  /** In dollars an hour. */
  highestPrice: string;
}

export const NEW_DRAFT: Draft = {
  prompt: '',
  tempo: '80',
  minutes: '5',
  count: 1,
  save: false,
  name: '',
};

export const NOTHING_CHOSEN: Choice = {
  counts: new Map(),
  edits: new Map(),
  own: [],
  draft: NEW_DRAFT,
  limit: LIMIT,
  highestPrice: HIGHEST_PRICE,
};

/** The map with this value, or without it. */
export function changed<T>(map: ReadonlyMap<string, T>, name: string, value: T | undefined) {
  const next = new Map(map);
  if (value === undefined) next.delete(name);
  else next.set(name, value);
  return next;
}

interface Choosing {
  choice: Choice;
  change: (changes: (choice: Choice) => Partial<Choice>) => void;
}

export const ChoiceContext = createContext<Choosing>({
  choice: NOTHING_CHOSEN,
  change: () => undefined,
});

export const useChoice = () => use(ChoiceContext);
