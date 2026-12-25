import { createContext, use } from 'react';

import type { Library, Track } from '../player/library';
import { matches } from '../player/selection';

/** The columns that sort: each is named after what of the track it shows. */
export type Column = 'name' | 'category' | 'mood' | 'tempo' | 'length' | 'made_at' | 'liked';

/** What the table shows of the library, and in which order. It says nothing of what is played. */
export interface View {
  category: string | null;
  mood: string | null;
  favourites: boolean;
  by: Column;
  /** In the words of `aria-sort`. */
  order: 'ascending' | 'descending';
}

export const START: View = {
  category: null,
  mood: null,
  favourites: false,
  by: 'made_at',
  order: 'descending',
};

/** After a click on the heading of this column: sorted by it, or if it was already, the other way round. */
export function sortedBy(view: View, by: Column): View {
  if (by === view.by) {
    return { ...view, order: view.order === 'ascending' ? 'descending' : 'ascending' };
  }
  // The newest and the liked are what one looks for.
  return { ...view, by, order: by === 'made_at' || by === 'liked' ? 'descending' : 'ascending' };
}

/** As a person sorts: `Harbor 9` is before `harbor 10`. Made once, as making it is what takes long. */
const names = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/**
 * The rows of the table, with those of `kept` whatever the filters say. Those that are equal in its order are the newest
 * first, whichever way it goes.
 */
export function shown(
  { tracks, categories, moods }: Pick<Library, 'tracks' | 'categories' | 'moods'>,
  { category, mood, favourites, by, order }: View,
  kept: ReadonlySet<string> = new Set(),
): Track[] {
  const place = (list: string[]) => (a: string, b: string) => list.indexOf(a) - list.indexOf(b);
  const byCategory = place(categories.map(({ name }) => name));
  const byMood = place(moods);
  const compare: Record<Column, (a: Track, b: Track) => number> = {
    name: (a, b) => names.compare(a.name, b.name),
    category: (a, b) => byCategory(a.category, b.category),
    mood: (a, b) => byMood(a.mood, b.mood),
    tempo: (a, b) => (a.tempo ?? 0) - (b.tempo ?? 0),
    length: (a, b) => a.length - b.length,
    made_at: (a, b) => Date.parse(a.made_at) - Date.parse(b.made_at),
    liked: (a, b) => Number(a.liked) - Number(b.liked),
  };
  const way = order === 'ascending' ? 1 : -1;
  /** One without a tempo is last both ways. */
  const isLast = (track: Track) => Number(by === 'tempo' && track.tempo === null);
  return tracks
    .filter(
      (track) =>
        kept.has(track.id) ||
        (matches(track, { favourites: false, category, mood }) && (track.liked || !favourites)),
    )
    .sort((a, b) => isLast(a) - isLast(b) || way * compare[by](a, b)); // the server gave the newest first
}

interface Viewing {
  view: View;
  change: (changes: (view: View) => View) => void;
}

export const ViewContext = createContext<Viewing>({ view: START, change: () => undefined });

export const useView = () => use(ViewContext);
