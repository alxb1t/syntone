/** For tests: tracks to judge. */

import type { AuditionTrack, Verdict } from './rule';

/** Its name is its id. All were made in one second, so that their ids give the order. */
export const track = (id: string, verdict: Verdict = 'new'): AuditionTrack => ({
  id,
  name: id,
  category: 'Electronic',
  mood: 'Steady',
  tempo: 96,
  length: 300,
  loudness: null,
  preset: null,
  edited: false,
  verdict,
  made_at: '2026-03-01T09:00:00Z',
  place: 0,
});
