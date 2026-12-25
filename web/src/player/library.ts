/** What the player gets from the server, and saves there: `src/syntone/server/player.py`. */

import type { PulseStrength } from '../parts';
import type { Selection } from './selection';

export interface Track {
  id: string;
  /** The one on screen. */
  name: string;
  category: string;
  mood: string;
  /** In seconds. */
  length: number;
  /** In LUFS; null for silence. */
  loudness: number | null;
  liked: boolean;
}

export interface Library {
  categories: { name: string; hue: number }[];
  /** From calm to driving. */
  moods: string[];
  /** Those that can be played, the newest first. */
  tracks: Track[];
  /** The last ones, of either app. */
  selection: Selection;
  pulse: PulseStrength;
}

export async function fetchLibrary(): Promise<Library> {
  return (await (await ask('player')).json()) as Library;
}

/** The file of a track, not decoded yet. */
export async function fetchAudio(id: string, signal: AbortSignal): Promise<ArrayBuffer> {
  return (await ask(`tracks/${id}/audio`, { signal })).arrayBuffer();
}

/** Every beat of a track, in seconds from its start. */
export async function fetchBeats(id: string, signal: AbortSignal): Promise<number[]> {
  return (await (await ask(`tracks/${id}/beats`, { signal })).json()) as number[];
}

export const saveSelection = (selection: Selection) => save('player/selection', selection);

export const savePulse = (strength: PulseStrength) => save('player/pulse', strength);

export const saveLiked = (id: string, liked: boolean) => save(`tracks/${id}/liked`, liked);

/** The track leaves the library. Its file stays. */
export const saveNotForMe = (id: string) => save(`tracks/${id}/not-for-me`);

async function save(address: string, value?: unknown): Promise<void> {
  await ask(address, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
    keepalive: true, // it arrives also when the page is closed right after the press
  });
}

async function ask(address: string, request?: RequestInit): Promise<Response> {
  const answer = await fetch(`/api/${address}`, request);
  if (!answer.ok) throw new Error(`/api/${address}: ${String(answer.status)}`);
  return answer;
}
