/** For tests: tracks to judge. */

import type { AuditionTrack, Verdict } from './audition';

/** Its name is its id. */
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
});
