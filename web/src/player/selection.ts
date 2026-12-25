import type { Track } from './library';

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
