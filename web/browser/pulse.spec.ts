import { expect, type Page } from '@playwright/test';

import { test } from './app';
import { alter, playOffline, rendered } from './music';

test.use({ music: 'sample' });

/** Tracks of the sample library, each the only one of its selection. `length` is in seconds. */
const TRACKS = [
  { name: 'uneven beats', category: 'Electronic', mood: 'Driving', length: 12, sampleRate: 44_100 },
  { name: 'a late first beat', category: 'Cinematic', mood: 'Calm', length: 16 },
  { name: 'no beat', category: 'Cinematic', mood: 'Steady', length: 10 },
];
type Track = (typeof TRACKS)[number];

/** Opens Listen on the selection that the track is alone in, with this strength of the pulse. */
async function openOn(page: Page, { category, mood }: Track, strength: string) {
  await alter(page, { selection: { favourites: false, category, mood } });
  await page.goto('/listen');
  await page.getByRole('button', { name: strength }).click();
}

/**
 * The track is alone, so it comes again over its own end: the first turn is the one that a press starts, and the
 * second the one that waits for the end of the first.
 */
const TURNS = ['first', 'second'];

/** What the app plays from the start of this turn of the track to its end, sample by sample, without the other turn. */
async function render(page: Page, track: Track, turn: number, strength: string) {
  const sampleRate = track.sampleRate ?? 48_000;
  await playOffline(page, { sampleRate, seconds: track.length * (turn + 1) + 1 });
  await openOn(page, track, strength);
  await page.getByRole('button', { name: 'Play' }).click();
  const { starts, left } = await rendered(page, { starts: 2, only: turn });
  const from = Math.round((starts[turn] ?? NaN) * sampleRate);
  return left.subarray(from, from + track.length * sampleRate);
}

/** The gain at each sample where there is sound to read it from, with the time in the track. */
function gainOf(pulsed: Float32Array, plain: Float32Array, sampleRate: number) {
  return Array.from(plain, (sample, i) => ({
    time: i / sampleRate,
    gain: (pulsed[i] ?? 0) / sample,
    heard: Math.abs(sample) > 0.000_01, // the track fades out at its end
  })).filter(({ heard }) => heard);
}

/** The times where the gain is at its highest between two dips. */
function peaksOf(gains: { time: number; gain: number }[], middle: number) {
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

const CASES = TRACKS.flatMap((track) => TURNS.map((name, turn) => ({ track, name, turn })));

for (const { track, name, turn } of CASES) {
  test(`${track.name}, ${name} turn: the pulse peaks on every beat, 12 to 20 times a second`, async ({
    page,
    context,
    request,
  }) => {
    const plain = await render(await context.newPage(), track, turn, 'Off');
    const pulsed = await render(page, track, turn, 'High');
    const { tracks } = (await (await request.get('/api/player')).json()) as {
      tracks: { id: string; category: string; mood: string }[];
    };
    const { id = '' } =
      tracks.find((t) => t.category === track.category && t.mood === track.mood) ?? {};
    const beats = (await (await request.get(`/api/tracks/${id}/beats`)).json()) as number[];
    expect(beats.length > 0).toBe(track.name !== 'no beat');

    const gains = gainOf(pulsed, plain, track.sampleRate ?? 48_000);
    const all = gains.map(({ gain }) => gain);
    expect(all.reduce((a, b) => Math.max(a, b))).toBeCloseTo(1, 4);
    expect(all.reduce((a, b) => Math.min(a, b))).toBeCloseTo(0.25, 4);

    const peaks = peaksOf(gains, 0.625);
    const off = beats.filter((beat) => !peaks.some((peak) => Math.abs(peak - beat) < 0.002));
    expect(off, 'beats without a peak').toEqual([]);

    // The intro and the end too: the first and the last pulse are at most one pulse from the edge.
    const gaps = [...peaks, track.length].map((time, i) => time - (peaks[i - 1] ?? 0));
    expect(Math.max(...gaps)).toBeLessThan(1 / 12);
    expect(Math.min(...gaps.slice(1, -1))).toBeGreaterThan(1 / 20);
  });
}
