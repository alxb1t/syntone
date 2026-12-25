const TARGET = -16; // LUFS
const MOST = 12; // dB; more would bring up the noise of a quiet track

/** What brings a track of this loudness, in LUFS, to the one all tracks have. Null is not known, or silence. */
export function gainFor(loudness: number | null): number {
  return loudness === null ? 1 : 10 ** (Math.min(MOST, TARGET - loudness) / 20);
}
