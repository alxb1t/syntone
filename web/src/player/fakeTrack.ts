/** For tests: a track as the server gives it. */

import type { Track } from './library';

export const fakeTrack = (id: string, changes: Partial<Track> = {}): Track => ({
  id,
  name: id.toUpperCase(),
  category: 'Electronic',
  mood: 'Calm',
  tempo: 72,
  length: 300,
  loudness: null,
  made_at: '2026-12-18T12:00:00Z',
  liked: false,
  heard: false,
  preset: null,
  ...changes,
});
