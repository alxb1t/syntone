/** What the server says of the audition, and what it saves: `src/syntone/server/audition.py`. */

import { ask } from '../session/api';
import type { AuditionTrack, Verdict } from './audition';

export interface AuditionNews {
  /** Every new one, the oldest first, and beside them those of the newest session and those that were asked for. */
  tracks: AuditionTrack[];
  /** The newest one, once it is over, and while one that it made is among them. */
  session: {
    /** So many tracks. */
    made: number;
    /** Seconds, until its GPU was released. */
    clock: number;
    /** In dollars; null when it is not known. */
    cost: number | null;
    released_at: string | null;
  } | null;
}

export async function getAudition(shown: string[]): Promise<AuditionNews> {
  const asked = new URLSearchParams(shown.map((id) => ['shown', id]));
  return (await ask(`/api/audition?${asked.toString()}`)) as AuditionNews;
}

/** In place of what was said of the track before. It arrives also when the page is closed while it is on its way. */
export async function saveVerdict(id: string, verdict: Verdict): Promise<void> {
  await ask(`/api/tracks/${id}/verdict`, 'PUT', verdict, { keepalive: true });
}
