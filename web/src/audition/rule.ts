/** An audition: the tracks to judge, the one it is at, and what can be taken back. Nothing here knows a page or a sound. */

export type Verdict = 'new' | 'liked' | 'kept' | 'not for me';

export interface AuditionTrack {
  id: string;
  name: string;
  category: string;
  mood: string;
  /** Beats a minute; null when no beat was found. */
  tempo: number | null;
  /** In seconds. */
  length: number;
  /** In LUFS; null for silence. */
  loudness: number | null;
  /** Null for a prompt of its own. */
  preset: string | null;
  /** The prompt of the preset was edited for it. */
  edited: boolean;
  /** `new` until it has one. */
  verdict: Verdict;
  /** In UTC, to the second. */
  made_at: string;
  /** Its place in the batch of the newest session, from 1; 0 when it is not of that one. */
  place: number;
}

/** A verdict of this audition that can be taken back. */
export interface Given {
  /** As it was before. */
  track: AuditionTrack;
  verdict: Verdict;
}

export interface Audition {
  /** The cards of the page, the oldest first. */
  tracks: AuditionTrack[];
  /** The id of the one to judge. Undefined when none is new, until a card is chosen. */
  current: string | undefined;
  /** All that can be taken back, the last one at the end. */
  given: Given[];
}

export const NOTHING_YET: Audition = { tracks: [], current: undefined, given: [] };

export const currentOf = ({ tracks, current }: Audition) => tracks.find(({ id }) => id === current);

export const heardOf = ({ tracks }: Audition) => tracks.filter((track) => !isNew(track)).length;

/** Where a track starts, in seconds: past its intro, unless it is short. */
export const startOf = ({ length }: AuditionTrack) => (length < 90 ? 0 : 45);

const isNew = ({ verdict }: AuditionTrack) => verdict === 'new';

/**
 * The new one after the current one, and after the last one the first. The current one only when no other is new, and
 * none of those that `cannot` be played.
 */
export function nextNew(
  { tracks, current }: Audition,
  cannot: ReadonlySet<string> = new Set(),
): string | undefined {
  const after = tracks.findIndex(({ id }) => id === current) + 1;
  return [...tracks.slice(after), ...tracks.slice(0, after)].find(
    (track) => isNew(track) && !cannot.has(track.id),
  )?.id;
}

/** The card beside the current one, whatever its verdict. */
export const cardBefore = ({ tracks, current }: Audition): string | undefined =>
  tracks[tracks.findIndex(({ id }) => id === current) - 1]?.id;

/** With what is known of the tracks now. It stays at the current one, or begins with the first new one. */
export function withTracks(audition: Audition, tracks: AuditionTrack[]): Audition {
  const isThere = tracks.some(({ id }) => id === audition.current);
  return { ...audition, tracks, current: isThere ? audition.current : tracks.find(isNew)?.id };
}

/** The track is there no more, and none of its verdicts can be taken back. */
export const without = (audition: Audition, id: string): Audition => ({
  ...withTracks(
    audition,
    audition.tracks.filter((track) => track.id !== id),
  ),
  given: audition.given.filter(({ track }) => track.id !== id),
});

/** This verdict on the current track; it moves on to the next new one. */
export function judge(audition: Audition, verdict: Verdict): Audition {
  const track = currentOf(audition);
  if (!track) return audition;
  const judged = withVerdict(audition, track.id, verdict);
  return { ...judged, current: nextNew(judged), given: [...audition.given, { track, verdict }] };
}

/** Takes the last verdict back, and goes to its track. */
export function takeBack(audition: Audition): Audition {
  const before = audition.given.at(-1)?.track;
  if (!before) return audition;
  const { id, verdict } = before;
  const given = audition.given.slice(0, -1);
  if (audition.tracks.some((track) => track.id === id)) {
    return { ...withVerdict(audition, id, verdict), current: id, given };
  }
  // The page was left since, and has it no more.
  const after = audition.tracks.findIndex((track) => isBefore(before, track));
  const tracks = audition.tracks.toSpliced(after < 0 ? audition.tracks.length : after, 0, before);
  return { tracks, current: id, given };
}

/** The order of the server, in `src/syntone/server/audition.py`. */
function isBefore(one: AuditionTrack, other: AuditionTrack): boolean {
  if (one.made_at !== other.made_at) return one.made_at < other.made_at;
  return one.place === other.place ? one.id < other.id : one.place < other.place;
}

export const toNextNew = (audition: Audition): Audition => ({
  ...audition,
  current: nextNew(audition) ?? audition.current,
});

export const goTo = (audition: Audition, id: string): Audition =>
  audition.tracks.some((track) => track.id === id) ? { ...audition, current: id } : audition;

/** The track has this verdict, whoever gave it. */
export const withVerdict = (audition: Audition, id: string, verdict: Verdict): Audition => ({
  ...audition,
  tracks: audition.tracks.map((track) => (track.id === id ? { ...track, verdict } : track)),
});

/** One can be taken back again, after those that were given `before` it. */
export function withUndo(audition: Audition, one: Given, before: readonly Given[]): Audition {
  const place = audition.given.findLastIndex((other) => before.includes(other)) + 1;
  return { ...audition, given: audition.given.toSpliced(place, 0, one) };
}

/** One of `given` can be taken back no more: it could not be saved. */
export const withoutUndo = (audition: Audition, one: Given): Audition => ({
  ...audition,
  given: audition.given.filter((other) => other !== one),
});
