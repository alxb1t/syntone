/** Reads the pulse out of what the app played. */

/** The gain at each sample where there is sound to read it from, with the time in the track. */
export function gainOf(pulsed: Float32Array, plain: Float32Array, sampleRate: number) {
  return Array.from(plain, (sample, i) => ({
    time: i / sampleRate,
    gain: (pulsed[i] ?? 0) / sample,
    heard: Math.abs(sample) > 0.000_01, // the track fades out at its end
  })).filter(({ heard }) => heard);
}

/** The times where the gain is at its highest between two dips. */
export function peaksOf(gains: { time: number; gain: number }[], middle: number) {
  const peaks: number[] = [];
  let highest: { time: number; gain: number } | undefined;
  let dipped = false; // the track may start on the way down
  for (const at of gains) {
    if (at.gain < middle) {
      if (highest && dipped) peaks.push(highest.time);
      highest = undefined;
      dipped = true;
    } else if (!highest || at.gain > highest.gain) {
      highest = at;
    }
  }
  return peaks;
}
