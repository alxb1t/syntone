/** What the player gets from the server, and saves there: `src/syntone/server/player.py`. */

import type { PulseStrength } from '../parts';
import { Refused } from '../session/api';
import type { Selection } from './selection';

export interface Track {
  id: string;
  /** The one on screen. */
  name: string;
  category: string;
  mood: string;
  /** In beats a minute; null when no beat was found. */
  tempo: number | null;
  /** In seconds. */
  length: number;
  /** In LUFS; null for silence. */
  loudness: number | null;
  /** A time in ISO form. */
  made_at: string;
  liked: boolean;
  /** Judged at least once. Until then it is new. */
  heard: boolean;
  /** The one it was made from; null for a prompt of its own. */
  preset: string | null;
}

/** A track that is not for me. */
export interface RemovedTrack extends Pick<Track, 'id' | 'name' | 'category' | 'mood'> {
  /** A time in ISO form. */
  removed_at: string;
}

export interface Library {
  categories: { name: string; hue: number }[];
  /** From calm to driving. */
  moods: string[];
  /** How strong the tracks of each mood pulse. */
  pulses: Record<string, PulseStrength>;
  /** Those that can be played, the newest first. */
  tracks: Track[];
  /** The last removed first. */
  not_for_me: RemovedTrack[];
  /** The last one, of either app. */
  selection: Selection;
  /**
   * Another one whenever anybody has changed the tracks or the pulses. The news of the session has it too. Empty here from a change
   * of this page until the library is read again.
   */
  revision: string;
}

export async function fetchLibrary(): Promise<Library> {
  return (await (await ask('player')).json()) as Library;
}

/** The track itself is why it cannot be played: what belongs to it is gone, or damaged. The server did its part. */
export class TrackFault extends Error {}

/** The file of a track, not decoded yet. */
export async function fetchAudio(id: string, signal: AbortSignal): Promise<ArrayBuffer> {
  return (await askOfTrack(id, 'audio', signal)).arrayBuffer();
}

/** Every beat of a track, in seconds from its start. */
export async function fetchBeats(id: string, signal: AbortSignal): Promise<number[]> {
  return (await (await askOfTrack(id, 'beats', signal)).json()) as number[];
}

export const saveSelection = (selection: Selection) => save('player/selection', selection);

export const savePulse = (mood: string, strength: PulseStrength) =>
  save(`moods/${encodeURIComponent(mood)}/pulse`, strength);

export const saveLiked = (id: string, liked: boolean) => save(`tracks/${id}/liked`, liked);

export const saveCategory = (id: string, category: string) =>
  save(`tracks/${id}/category`, category);

export const saveMood = (id: string, mood: string) => save(`tracks/${id}/mood`, mood);

/** Gives the name that the track has now: after an empty one, the one it was given. */
export async function saveName(id: string, name: string): Promise<string> {
  return (await (await send(`tracks/${id}/name`, name)).json()) as string;
}

/** The track leaves the library. Its file stays, until it is deleted. */
export const saveNotForMe = (id: string) => save(`tracks/${id}/not-for-me`);

/** The track is in the library again, as it was. */
export const saveBroughtBack = (id: string) => save(`tracks/${id}/not-for-me`, undefined, 'DELETE');

/** For good, with its file. The server does it only to a track that is not for me. */
export const saveDeleted = (id: string) => save(`tracks/${id}`, undefined, 'DELETE');

async function save(address: string, value?: unknown, method?: string): Promise<void> {
  await send(address, value, method);
}

function send(address: string, value?: unknown, method = 'PUT'): Promise<Response> {
  return ask(address, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
    keepalive: true, // it arrives also when the page is closed right after the press
  });
}

async function askOfTrack(id: string, what: string, signal: AbortSignal): Promise<Response> {
  const address = `tracks/${id}/${what}`;
  const answer = await fetch(`/api/${address}`, { signal });
  if (answer.status === 404) throw new TrackFault(`/api/${address} is not there`);
  return checked(answer, address);
}

async function ask(address: string, request?: RequestInit): Promise<Response> {
  return checked(await fetch(`/api/${address}`, request), address);
}

function checked(answer: Response, address: string): Response {
  if (!answer.ok) throw new Refused(`/api/${address}: ${String(answer.status)}`, answer.status);
  return answer;
}
