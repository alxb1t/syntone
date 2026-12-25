import type { Library, Track } from './library';

/** Favourites, or one category or any with one mood or any. With all of them empty it is Everything. */
export interface Selection {
  favourites: boolean;
  category: string | null;
  mood: string | null;
}

export function matches(
  track: Pick<Track, 'category' | 'mood' | 'liked'>,
  { favourites, category, mood }: Selection,
): boolean {
  if (favourites) return track.liked;
  return (!category || track.category === category) && (!mood || track.mood === mood);
}

/** The tracks to choose from, the newest first. */
export function chosen({ tracks, selection }: Pick<Library, 'tracks' | 'selection'>): Track[] {
  return tracks.filter((track) => matches(track, selection));
}

export const countOf = (tracks: Track[], selection: Selection) =>
  chosen({ tracks, selection }).length;

export const isSame = (a: Selection, b: Selection) =>
  a.favourites === b.favourites && a.category === b.category && a.mood === b.mood;

/** What is left of a saved selection when the library no longer has its category or its mood. */
export function thatExists(
  { favourites, category, mood }: Selection,
  { categories, moods }: Pick<Library, 'categories' | 'moods'>,
): Selection {
  return {
    favourites,
    category: categories.some(({ name }) => name === category) ? category : null,
    mood: mood && moods.includes(mood) ? mood : null,
  };
}

/**
 * What to offer when nothing matches the selection, only what has tracks: the nearest one with a mood, when there is
 * one, and the next wider one. spec.md, section 2, has the rule.
 */
export function instead({
  tracks,
  selection: { category, mood },
  moods,
}: Pick<Library, 'tracks' | 'selection' | 'moods'>): Selection[] {
  const of = (category: string | null, mood: string | null) => ({
    favourites: false,
    category,
    mood,
  });
  const has = (selection: Selection) => countOf(tracks, selection) > 0;
  const far = (other: string) => Math.abs(moods.indexOf(other) - moods.indexOf(mood ?? ''));
  // The order of the moods is from calm to driving, and sorting keeps it on a tie.
  const inCategory = moods.toSorted((a, b) => far(a) - far(b)).map((other) => of(category, other));
  const nearest = mood ? [...inCategory, of(null, mood)] : [];
  const wider = [of(category, null), of(null, null)];
  return [nearest.find(has), wider.find(has)].filter((selection) => selection !== undefined);
}

/** `Cinematic · Calm` */
export function labelOf({ favourites, category, mood }: Selection): string {
  if (favourites) return 'Favourites';
  return [category, mood].filter(Boolean).join(' · ') || 'Everything';
}

/** Why there is no track to play. */
export function whyNothing({ tracks, selection }: Pick<Library, 'tracks' | 'selection'>): string {
  return tracks.length === 0 ? 'No tracks yet' : `Nothing in ${labelOf(selection)}`;
}
