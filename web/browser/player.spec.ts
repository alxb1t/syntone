import { expect } from '@playwright/test';

import { test } from './app';
import {
  audioOf,
  blocksOf,
  BOTH,
  CLICK,
  comesTo,
  control,
  fadeOf,
  fromOutside,
  give,
  hears,
  hold,
  largestStep,
  LEFT,
  levelOf,
  longestSilence,
  noChance,
  open,
  playOffline,
  press,
  rendered,
  RIGHT,
  stateOf,
  track,
} from './music';

test('a track ends with a fade of 4 s into the next, each at the same loudness', async ({
  page,
}) => {
  const sampleRate = 8000;
  await noChance(page);
  await playOffline(page, { sampleRate, seconds: 16 });
  await give(page, [
    { ...LEFT, length: 10, loudness: -10 },
    { ...RIGHT, length: 10, loudness: -40 },
  ]);
  await page.goto('/listen');
  await press(page, 'Play');
  const { starts, left, right } = await rendered(page, { starts: 2 });

  const [first = NaN, second = NaN] = starts;
  expect(second - first).toBeCloseTo(6, 9);
  const at = (time: number) =>
    [left, right].map((samples) => samples[Math.round((first + time) * sampleRate)] ?? NaN);
  const down = 0.5 * 10 ** (-6 / 20);
  const up = 0.5 * 10 ** (12 / 20); // no more than that, though -16 LUFS is further
  const expected = [
    [1, 1, 0],
    [5.99, 1, 0],
    [7, Math.cos(Math.PI / 8), Math.sin(Math.PI / 8)],
    [8, Math.SQRT1_2, Math.SQRT1_2],
    [9.99, 0, 1],
    [11.9, 0, 1],
  ];
  for (const [time = NaN, one = NaN, two = NaN] of expected) {
    const [l, r] = at(time);
    expect(l, `left at ${String(time)}`).toBeCloseTo(one * down, 2);
    expect(r, `right at ${String(time)}`).toBeCloseTo(two * up, 2);
  }
});

test('one track after another, without a gap or a click, and without a timer of the page', async ({
  page,
}) => {
  // What a tab in the background comes to, and worse: no timer ever ends.
  await page.addInitScript(() => {
    Object.assign(window, { setTimeout: () => 0, setInterval: () => 0 });
  });
  await open(page, [
    { ...LEFT, length: 2.4 },
    { ...RIGHT, length: 2 },
    { ...BOTH, length: 0.3 },
  ]);
  await press(page, 'Play');

  await expect(track(page)).toHaveText('right');
  await comesTo(page, 5);
  const blocks = await blocksOf(page);
  expect(longestSilence(blocks)).toBeLessThan(0.01);
  expect(largestStep(blocks)).toBeLessThan(CLICK);
  // The order in which they were the loud one. The very short one never is.
  const loud = blocks.flatMap(({ left, right }) => {
    if (left > 0.4 && right < 0.2) return ['left'];
    return right > 0.4 && left < 0.2 ? ['right'] : [];
  });
  expect(loud.filter((name, i) => name !== loud[i - 1]).slice(0, 4)).toEqual([
    'left',
    'right',
    'left',
    'right',
  ]);
});

test('a track alone repeats itself, one over the other', async ({ page }) => {
  await open(page, [{ ...LEFT, length: 1.5 }]);
  await press(page, 'Play');

  await comesTo(page, 4);
  const blocks = await blocksOf(page);
  expect(longestSilence(blocks)).toBeLessThan(0.01);
  expect(largestStep(blocks)).toBeLessThan(CLICK);
  // Two of equal power together are louder than one: 0.5 × √2.
  expect(Math.max(...blocks.map(({ left }) => left))).toBeCloseTo(0.707, 2);
});

test('Next and Previous fade to the other track in a second', async ({ page }) => {
  await open(page, [LEFT, RIGHT, BOTH]);
  await expect(page.getByRole('button', { name: 'Previous' })).toBeDisabled();
  await press(page, 'Play');
  await hears(page, 0.5, 0);

  await press(page, 'Next');
  await expect(track(page)).toHaveText('right');
  await hears(page, 0, 0.5);
  const blocks = await blocksOf(page);
  expect(fadeOf(blocks)).toBeGreaterThan(0.95);
  expect(fadeOf(blocks)).toBeLessThan(1.05);

  await press(page, 'Next');
  await hears(page, 0.3, 0.3);
  await press(page, 'Previous');
  await expect(track(page)).toHaveText('right');
  await hears(page, 0, 0.5);
  await press(page, 'Previous');
  await expect(track(page)).toHaveText('left');
  await expect(page.getByRole('button', { name: 'Previous' })).toBeDisabled();
  await hears(page, 0.5, 0);

  const all = await blocksOf(page);
  expect(largestStep(all)).toBeLessThan(CLICK);
  expect(longestSilence(all)).toBeLessThan(0.01);
});

test('a second press during a fade acts at once', async ({ page }) => {
  // The third one is not heard, so what is left of the other two is.
  await open(page, [{ ...LEFT, length: 6 }, RIGHT, { ...BOTH, level: [0, 0] }]);
  await press(page, 'Play');
  // The first one ends with a fade of 3 s. The press comes early in it.
  await expect(track(page)).toHaveText('right');
  await expect.poll(async () => (await levelOf(page)())[1]).toBeGreaterThan(0.05);
  await press(page, 'Next');
  await expect(track(page)).toHaveText('both');
  await hears(page, 0, 0);

  const blocks = await blocksOf(page);
  const top = blocks.reduce((a, b) => (b.right > a.right ? b : a));
  const end = blocks.findLast(({ left, right }) => Math.max(left, right) > 0.001);
  expect(top.left).toBeGreaterThan(0.1); // both were there
  expect((end?.time ?? NaN) - top.time).toBeLessThan(1.05);
  expect(largestStep(blocks)).toBeLessThan(CLICK);
});

test('Next twice quickly ends on the second track', async ({ page }) => {
  await open(page, [LEFT, RIGHT, BOTH]);
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await page.getByRole('button', { name: 'Next' }).dblclick();

  await expect(track(page)).toHaveText('both');
  await hears(page, 0.3, 0.3);
  expect(largestStep(await blocksOf(page))).toBeLessThan(CLICK);
});

test('a track that comes late does not start once another was asked for', async ({ page }) => {
  await open(page, [LEFT, RIGHT, { ...BOTH, level: [0.3, 0] }]);
  const right = await hold(page, RIGHT);
  await press(page, 'Play');
  await right.asked;
  await hears(page, 0.5, 0);

  await press(page, 'Next');
  await expect(track(page)).toHaveText('right');
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  expect(await levelOf(page)()).toEqual([0.5, 0]); // the one before plays on until then

  await press(page, 'Next');
  await hears(page, 0.3, 0);
  right.letGo();
  await press(page, 'Next'); // again the first one, and time for the late one to do harm
  await hears(page, 0.5, 0);
  expect(Math.max(...(await blocksOf(page)).map(({ right }) => right))).toBe(0);
});

test('back before the next track has come, the first plays on as if nothing was', async ({
  page,
}) => {
  await open(page, [LEFT, RIGHT]);
  const right = await hold(page, RIGHT);
  await press(page, 'Play');
  await right.asked;
  await hears(page, 0.5, 0);

  await press(page, 'Next');
  await press(page, 'Previous');
  right.letGo();
  await expect(track(page)).toHaveText('left');
  const from = (await blocksOf(page)).length;
  await expect.poll(async () => (await blocksOf(page)).length).toBeGreaterThan(from + 400);
  const after = (await blocksOf(page)).slice(from - 1);
  expect(Math.min(...after.map(({ left }) => left))).toBeCloseTo(0.5, 3);
  expect(Math.max(...after.map(({ right }) => right))).toBe(0);
});

test('a next track that comes only after the end starts then', async ({ page }) => {
  await open(page, [{ ...LEFT, length: 1 }, RIGHT]);
  const right = await hold(page, RIGHT);
  await press(page, 'Play');
  await right.asked;
  await expect(track(page)).toHaveText('right');
  await hears(page, 0, 0);
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();

  right.letGo();
  await hears(page, 0, 0.5);
  expect(largestStep(await blocksOf(page))).toBeLessThan(CLICK);
});

test('Pause during a fade holds it, and Play goes on with it', async ({ page }) => {
  await open(page, [{ ...LEFT, length: 6 }, RIGHT]);
  await press(page, 'Play');
  await expect.poll(async () => (await levelOf(page)())[1]).toBeGreaterThan(0.02); // of 3 s
  await press(page, 'Pause');
  await expect.poll(stateOf(page)).toBe('suspended');
  const { time = NaN } = (await blocksOf(page)).at(-1) ?? {};

  await press(page, 'Play');
  await hears(page, 0, 0.5);
  const blocks = await blocksOf(page);
  expect(largestStep(blocks)).toBeLessThan(CLICK);
  expect(blocks.find((block) => block.time > time + 0.1)?.left).toBeGreaterThan(0.02);
});

test('Pause and Play while a track is on its way start it once, and Pause keeps it quiet', async ({
  page,
}) => {
  await open(page, [LEFT]);
  const left = await hold(page, LEFT);
  await press(page, 'Play');
  await left.asked;
  await press(page, 'Pause');
  await press(page, 'Play');
  await press(page, 'Pause');
  left.letGo();
  await expect.poll(stateOf(page)).toBe('suspended');
  expect(Math.max(...(await blocksOf(page)).map(({ left }) => left), 0)).toBe(0);

  await press(page, 'Play');
  await hears(page, 0.5, 0);
  expect(Math.max(...(await blocksOf(page)).map(({ left }) => left))).toBeLessThan(0.501);
});

test('Next while paused stays paused, and the old track is not heard again', async ({ page }) => {
  await open(page, [LEFT, RIGHT]);
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await press(page, 'Pause');
  await expect.poll(stateOf(page)).toBe('suspended');
  const paused = (await blocksOf(page)).length;

  await press(page, 'Next');
  await expect(track(page)).toHaveText('right');
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  await press(page, 'Play');
  await hears(page, 0, 0.5);
  const after = (await blocksOf(page)).slice(paused + 8); // the last ones of before may come late
  expect(Math.max(...after.map(({ left }) => left))).toBeLessThan(CLICK);
});

test('Next in the moment after Pause does not click, however late the page is', async ({
  page,
}) => {
  // On a busy machine the sound is this far ahead of the time that the page reads.
  await page.addInitScript(() => {
    const time = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'currentTime');
    Object.defineProperty(BaseAudioContext.prototype, 'currentTime', {
      get(this: BaseAudioContext) {
        return Math.max(0, (time?.get?.call(this) as number) - 0.015);
      },
    });
  });
  await open(page, [LEFT, RIGHT]);
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await page.evaluate(() => {
    for (const name of ['Pause', 'Next']) {
      document.querySelector<HTMLElement>(`[aria-label="${name}"]`)?.click();
    }
  });
  await expect.poll(stateOf(page)).toBe('suspended');
  await expect(track(page)).toHaveText('right');
  await press(page, 'Play');
  await hears(page, 0, 0.5);
  expect(largestStep(await blocksOf(page))).toBeLessThan(CLICK);
});

test('a track that cannot be played is passed over', async ({ page }) => {
  await open(page, [LEFT, RIGHT, BOTH, { ...BOTH, name: 'last', level: [0.5, 0.3] }]);
  await page.route(audioOf(LEFT), (route) => route.fulfill({ status: 404 }));
  await page.route(audioOf(BOTH), (route) => route.fulfill({ body: 'no audio' }));
  await press(page, 'Play');
  await expect(track(page)).toHaveText('right');
  await hears(page, 0, 0.5);

  await press(page, 'Next');
  await hears(page, 0.5, 0.3);
  await expect(track(page)).toHaveText('last');
  await press(page, 'Previous');
  await expect(track(page)).toHaveText('right');
});

test('when no track can be played, the player stands paused, and Play tries again', async ({
  page,
}) => {
  await open(page, [LEFT, RIGHT, BOTH]);
  const asked: string[] = [];
  let there = false;
  await page.route('/api/tracks/*/audio', async (route) => {
    asked.push(route.request().url());
    await (there ? route.fallback() : route.fulfill({ status: 404 }));
  });
  await press(page, 'Play');
  await expect.poll(stateOf(page)).toBe('suspended');
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled();
  await expect(track(page)).not.toBeEmpty();
  expect(new Set(asked).size).toBe(3);
  expect(asked).toHaveLength(3); // each once, and no more

  there = true;
  await press(page, 'Play');
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect.poll(async () => Math.max(...(await levelOf(page)()))).toBeGreaterThan(0.29);
});

test('of all tracks that were decoded, the current and the next one stay in memory', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const decoded: WeakRef<AudioBuffer>[] = [];
    Object.assign(window, { decoded });
    const decode = Reflect.get(BaseAudioContext.prototype, 'decodeAudioData');
    BaseAudioContext.prototype.decodeAudioData = async function (file) {
      const audio = await decode.call(this, file);
      decoded.push(new WeakRef(audio));
      return audio;
    };
  });
  const tones = Array.from({ length: 9 }, (_, i) => ({ ...LEFT, name: `t${String(i)}` }));
  await open(page, tones);
  const decoded = () =>
    page.evaluate(() => {
      const { decoded } = window as unknown as { decoded: WeakRef<AudioBuffer>[] };
      return [decoded.length, decoded.filter((audio) => audio.deref()).length];
    });
  const inMemory = async () => {
    await page.requestGC();
    return (await decoded())[1];
  };
  await press(page, 'Play');
  await expect.poll(async () => (await decoded())[0]).toBe(2);
  for (let presses = 1; presses <= 4; presses++) {
    await press(page, 'Next');
    await expect.poll(async () => (await decoded())[0]).toBe(2 + presses); // the next one waits
  }
  await expect.poll(inMemory).toBe(2);

  // The time of the sound stands still now.
  await press(page, 'Pause');
  await expect.poll(stateOf(page)).toBe('suspended');
  await press(page, 'Next');
  await press(page, 'Next');
  await expect.poll(async () => (await decoded())[0]).toBe(7);
  await expect.poll(inMemory).toBeLessThanOrEqual(2);
});

test('when the file of the pulse could not be loaded, the next press of Play loads it', async ({
  page,
  server,
}) => {
  await open(page, [LEFT]);
  // `page.route` does not see this file, so the server itself is away. The track does not come from there.
  await server.restart(async () => {
    for (let presses = 0; presses < 2; presses++) {
      const failed = page.waitForEvent('console', (line) => line.text().includes('cannot be'));
      await press(page, 'Play');
      await failed;
      await expect.poll(stateOf(page)).toBe('suspended');
      await expect(page.getByText('paused')).toBeVisible();
    }
  });
  await press(page, 'Play');
  await hears(page, 0.5, 0);
});

test('when the new selection cannot be played, the track before it is not heard under its name', async ({
  page,
}) => {
  const steady = { ...RIGHT, mood: 'Steady' };
  await open(page, [LEFT, steady], { mood: 'Calm' });
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  let isThere = false;
  await page.route(audioOf(steady), (route) =>
    isThere ? route.fallback() : route.fulfill({ status: 404 }),
  );
  await control(page).click();
  await page.getByRole('button', { name: 'Any, Steady, 1 track' }).click();
  await expect.poll(stateOf(page)).toBe('suspended');
  await expect(track(page)).toHaveText('right');
  const { time = NaN } = (await blocksOf(page)).at(-1) ?? {};

  isThere = true;
  const right = await hold(page, steady);
  await press(page, 'Play');
  await right.asked;
  await comesTo(page, time + 0.5);
  right.letGo();
  await hears(page, 0, 0.5);
  const blocks = await blocksOf(page);
  const after = blocks.filter((block) => block.time > time);
  expect(Math.max(...after.map(({ left }) => left))).toBeLessThan(CLICK);
  expect(largestStep(blocks)).toBeLessThan(CLICK);
});

test('when the browser stops the sound, the player stands paused, and Play brings it back', async ({
  page,
}) => {
  await open(page, [LEFT, RIGHT]);
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  // As when the computer goes to sleep.
  const stopped = await fromOutside(page, 'suspend');
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  await expect(page.getByText('paused')).toBeVisible();

  // Some browsers go on by themselves when it wakes up. The player is still paused, and its clock stands.
  await fromOutside(page, 'resume');
  await comesTo(page, stopped + 0.02);
  await expect.poll(stateOf(page)).toBe('suspended');
  const after = (await blocksOf(page)).filter(({ time }) => time > stopped);
  expect(Math.max(...after.map(({ left }) => left))).toBe(0);

  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(track(page)).toHaveText('left');
});

test('when the browser refuses to start the sound, the player stands paused', async ({ page }) => {
  await open(page, [LEFT]);
  await page.evaluate(() => {
    AudioContext.prototype.resume = () => {
      Reflect.deleteProperty(AudioContext.prototype, 'resume'); // the recorder's class has its own only now
      return Promise.reject(new Error('not now'));
    };
  });
  await press(page, 'Play');
  await expect(page.getByText('paused')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  await press(page, 'Play');
  await hears(page, 0.5, 0);
});

test('Play right after Pause plays on, however late the browser says that it had stopped', async ({
  page,
}) => {
  await open(page, [LEFT]);
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  // Play comes at the very moment in which the sound is stopped.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        AudioContext.prototype.suspend = function () {
          Reflect.deleteProperty(AudioContext.prototype, 'suspend');
          const stopped = this.suspend();
          document.querySelector<HTMLElement>('[aria-label="Play"]')?.click();
          resolve();
          return stopped;
        };
        document.querySelector<HTMLElement>('[aria-label="Pause"]')?.click();
      }),
  );
  await hears(page, 0.5, 0);
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
});
