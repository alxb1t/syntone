import { expect, type Page } from '@playwright/test';

import { test } from './app';

test.use({ music: 'sample' });

/**
 * Each track the app decodes becomes a minute of one steady level, so that what comes out is the gain
 * itself. It goes on to the sound card through an analyser that `gain` reads.
 */
async function listenIn(page: Page) {
  await page.addInitScript(() => {
    class Heard extends AudioContext {
      readonly analyser: AnalyserNode;
      constructor(options?: AudioContextOptions) {
        super(options);
        this.analyser = new AnalyserNode(this, { fftSize: 16_384 }); // about 0.35 s: some pulses
        this.analyser.connect(super.destination);
        Object.assign(window, { heard: this });
      }
      override get destination(): AudioDestinationNode {
        return this.analyser as unknown as AudioDestinationNode;
      }
      override async decodeAudioData(bytes: ArrayBuffer) {
        const { numberOfChannels, sampleRate } = await super.decodeAudioData(bytes);
        const audio = new AudioBuffer({ numberOfChannels, sampleRate, length: 60 * sampleRate });
        for (let i = 0; i < numberOfChannels; i++) audio.getChannelData(i).fill(1);
        return audio;
      }
    }
    Object.assign(window, { AudioContext: Heard });
  });
}

/** The lowest and the highest gain of the last third of a second, and whether time goes on. */
const gain = (page: Page) => () =>
  page.evaluate(() => {
    const { heard } = window as unknown as {
      heard: AudioContext & { analyser: AnalyserNode };
    };
    const samples = new Float32Array(heard.analyser.fftSize);
    heard.analyser.getFloatTimeDomainData(samples);
    return [Math.min(...samples), Math.max(...samples), heard.state].map((value) =>
      typeof value === 'number' ? value.toFixed(2) : value,
    );
  });

test('Listen opens paused, on a track of the saved selection', async ({ page }) => {
  await listenIn(page);
  await page.goto('/listen');

  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled();
  await expect(page.getByRole('heading')).toHaveText(/^\w+ \w+$/);
  await expect(page.getByRole('button', { pressed: true })).toHaveCount(1);
  expect(await page.evaluate(() => 'heard' in window)).toBe(false);
});

test('a track plays, its pulse follows the strength, and it pauses', async ({ page }) => {
  await listenIn(page);
  await page.goto('/listen');
  await page.getByRole('button', { name: 'High' }).click();

  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect.poll(gain(page)).toEqual(['0.25', '1.00', 'running']);

  await page.getByRole('button', { name: 'Low' }).click();
  await expect.poll(gain(page)).toEqual(['0.70', '1.00', 'running']);
  await page.getByRole('button', { name: 'Off' }).click();
  await expect.poll(gain(page)).toEqual(['1.00', '1.00', 'running']);

  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  await expect.poll(async () => (await gain(page)())[2]).toBe('suspended');
  await page.getByRole('button', { name: 'Play' }).click();
  await expect.poll(async () => (await gain(page)())[2]).toBe('running');
});

test('the pulse strength is there again after a reload', async ({ page }) => {
  await page.goto('/listen');
  for (const strength of ['Low', 'High']) {
    const saved = page.waitForResponse('/api/player/pulse');
    await page.getByRole('button', { name: strength }).click();
    await saved;
    await page.reload();
    await expect(page.getByRole('button', { pressed: true })).toHaveText(strength);
  }
});

test('an empty library has nothing to play', async ({ page }) => {
  await page.route('/api/player', async (route) => {
    const response = await route.fetch();
    const library = (await response.json()) as object;
    await route.fulfill({ response, json: { ...library, tracks: [] } });
  });
  await page.goto('/listen');

  await expect(page.getByRole('button', { name: 'Play' })).toBeDisabled();
});

test('a track whose audio cannot be had leaves the player paused, and Play tries again', async ({
  page,
}) => {
  await listenIn(page);
  await page.route('/api/tracks/*/audio', (route) => route.fulfill({ status: 404 }), { times: 1 });
  await page.goto('/listen');

  const refused = page.waitForEvent('console', (message) =>
    message.text().includes('cannot be played'),
  );
  await page.getByRole('button', { name: 'Play' }).click();
  await refused;
  await page.getByRole('button', { name: 'Play' }).click();

  await expect.poll(async () => (await gain(page)())[1]).toBe('1.00');
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
});
