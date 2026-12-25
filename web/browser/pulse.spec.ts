import { expect, type Page } from '@playwright/test';

import { test } from './app';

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
  await page.route('/api/player', async (route) => {
    const response = await route.fetch();
    const library = (await response.json()) as object;
    await route.fulfill({
      response,
      json: { ...library, selection: { favourites: false, category, mood } },
    });
  });
  await page.goto('/listen');
  await page.getByRole('button', { name: strength }).click();
}

/**
 * What the app plays from the press of Play to the end of the track, sample by sample. The app has
 * its own chain, but Chrome renders it at once, and not to the sound card.
 */
async function render(page: Page, track: Track, strength: string) {
  const sampleRate = track.sampleRate ?? 48_000;
  await page.addInitScript(
    ({ sampleRate, seconds }) => {
      class Rendered extends OfflineAudioContext {
        constructor() {
          super({ numberOfChannels: 2, length: seconds * sampleRate, sampleRate });
        }
        // The app pauses and goes on with these. Here nothing plays before the test asks for it.
        override resume = () => Promise.resolve();
        override suspend = () => Promise.resolve();
      }
      Object.assign(window, { AudioContext: Rendered });

      const start = Reflect.get(AudioBufferSourceNode.prototype, 'start');
      const started = new Promise((resolve) => {
        AudioBufferSourceNode.prototype.start = function (when = 0) {
          start.call(this, when);
          resolve({ context: this.context, when });
        };
      });
      Object.assign(window, { started });
    },
    { sampleRate, seconds: track.length + 1 },
  );
  await openOn(page, track, strength);
  await page.getByRole('button', { name: 'Play' }).click();
  const rendered = await page.evaluate(async () => {
    const { context, when } = await (
      window as unknown as { started: Promise<{ context: OfflineAudioContext; when: number }> }
    ).started;
    const samples = (await context.startRendering()).getChannelData(0);
    const url = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => {
        resolve(reader.result as string);
      };
      reader.readAsDataURL(new Blob([samples]));
    });
    return { when, base64: url.slice(url.indexOf(',') + 1) };
  });
  const bytes = Uint8Array.from(Buffer.from(rendered.base64, 'base64'));
  const from = Math.round(rendered.when * sampleRate);
  return new Float32Array(bytes.buffer).subarray(from, from + track.length * sampleRate);
}

/** The gain at each sample where there is sound to read it from, with the time in the track. */
function gainOf(pulsed: Float32Array, plain: Float32Array, sampleRate: number) {
  return Array.from(plain, (sample, i) => ({
    time: i / sampleRate,
    gain: (pulsed[i] ?? 0) / sample,
    heard: Math.abs(sample) > 0.001,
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

for (const track of TRACKS) {
  test(`${track.name}: the pulse peaks on every beat, 12 to 20 times a second`, async ({
    page,
    context,
    request,
  }) => {
    const plain = await render(await context.newPage(), track, 'Off');
    const pulsed = await render(page, track, 'High');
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
