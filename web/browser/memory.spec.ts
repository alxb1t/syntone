/**
 * How many tracks are held decoded, whatever is pressed: each is large. Two as a rule, and a third one for as long as the
 * track that was asked for is on its way while two others sound.
 */

import { expect, type Page } from '@playwright/test';

import { test } from './app';
import { countDecoded, WITH_GC } from './decoded';
import {
  blocksOf,
  CLICK,
  gate,
  hears,
  largestStep,
  LEFT,
  longestSilence,
  open,
  press,
  RIGHT,
  stateOf,
  type Tone,
  track,
} from './music';

test.use({ launchOptions: WITH_GC });

const TONES: Tone[] = Array.from({ length: 9 }, (_, i) => ({
  ...LEFT,
  name: `t${String(i)}`,
  level: [(i + 1) / 20, 0],
}));
const nameOf = (i: number) => TONES[i]?.name ?? '';
const heard = (page: Page, i: number) => hears(page, (i + 1) / 20, 0);

test('the one after the next is loaded only once the one before has faded out', async ({
  page,
}) => {
  const { decoded, most } = await countDecoded(page);
  await open(page, TONES);
  await press(page, 'Play');
  await heard(page, 0);
  await expect.poll(decoded).toBe(2);
  for (let i = 1; i <= 4; i++) {
    await press(page, 'Next');
    await heard(page, i); // at once: it was there
    await expect.poll(decoded).toBe(2 + i);
  }
  expect(await most()).toBe(2);
});

test('the one that has faded out is not held until all of the one in its place has come', async ({
  page,
}) => {
  const { decoded, most } = await countDecoded(page);
  await open(page, TONES);
  const { free, letGo } = gate();
  await page.route(`/api/tracks/${nameOf(2)}/beats`, async (route) => {
    await free;
    await route.fallback();
  });
  await press(page, 'Play');
  await heard(page, 0);
  await expect.poll(decoded).toBe(2);
  await press(page, 'Next');
  await expect.poll(decoded).toBe(3); // its audio is here, and its beats are not
  expect(await most()).toBe(2);
  letGo();
  await press(page, 'Next');
  await heard(page, 2);
});

test('however often Next is pressed, there are never four', async ({ page }) => {
  const { most } = await countDecoded(page);
  await open(page, TONES);
  await press(page, 'Play');
  await heard(page, 0);
  for (let i = 1; i <= 7; i++) {
    await press(page, 'Next');
    await page.waitForTimeout(i * 60); // some of them while the one before is decoded
  }
  await expect(track(page)).toHaveText(nameOf(7));
  await heard(page, 7);
  expect(await most()).toBeLessThanOrEqual(3);
});

test('Next in the fade at the end of a track leads on without a gap or a click', async ({
  page,
}) => {
  const { decoded, most } = await countDecoded(page);
  await open(page, TONES);
  await press(page, 'Play');
  await expect.poll(decoded).toBe(2);
  await page.getByRole('slider', { name: 'Position in t0' }).fill('55');
  await expect(track(page)).toHaveText('t1');
  await press(page, 'Next');
  await expect(track(page)).toHaveText('t2');
  await heard(page, 2);
  expect(await most()).toBeLessThanOrEqual(3); // both of the others may still sound as it comes
  await expect.poll(decoded).toBe(4);
  const blocks = await blocksOf(page);
  expect(longestSilence(blocks)).toBeLessThan(0.01);
  expect(largestStep(blocks)).toBeLessThan(CLICK);
});

test('another place in the track, and back to the one that still fades out, load nothing again', async ({
  page,
}) => {
  const { decoded, most } = await countDecoded(page);
  await open(page, TONES);
  await press(page, 'Play');
  await expect.poll(decoded).toBe(2);
  await page.getByRole('slider', { name: 'Position in t0' }).fill('30');
  await heard(page, 0);
  await page.evaluate(() => {
    for (const name of ['Next', 'Previous']) {
      document.querySelector<HTMLElement>(`[aria-label="${name}"]`)?.click();
    }
  });
  await expect(track(page)).toHaveText('t0');
  await heard(page, 0);
  await press(page, 'Next');
  await heard(page, 1);
  await expect.poll(decoded).toBe(3); // the third, after all that
  expect(await most()).toBe(2);
});

test('at the end of a track the next one is there, and the one after it comes when the fade is over', async ({
  page,
}) => {
  const { decoded, most } = await countDecoded(page);
  await open(page, TONES);
  await press(page, 'Play');
  await expect.poll(decoded).toBe(2);
  for (const i of [0, 1]) {
    await page.getByRole('slider', { name: `Position in ${nameOf(i)}` }).fill('55');
    await expect(track(page)).toHaveText(nameOf(i + 1));
    await heard(page, i + 1);
    await expect.poll(decoded).toBe(3 + i);
  }
  const blocks = await blocksOf(page);
  expect(longestSilence(blocks)).toBeLessThan(0.01);
  expect(largestStep(blocks)).toBeLessThan(CLICK);
  expect(await most()).toBe(2);
});

test('after 5 minutes of pause none is left, and Play goes on at the same place', async ({
  page,
}) => {
  await page.clock.install();
  const { decoded, inMemory } = await countDecoded(page);
  const long: Tone = { ...LEFT, name: 'long', later: { from: 40, level: [0, 0.5] } };
  await open(page, [long, RIGHT]);
  await press(page, 'Play');
  await expect.poll(decoded).toBe(2);
  const position = page.getByRole('slider', { name: 'Position in long' });
  await position.fill('45');
  await hears(page, 0, 0.5);
  await press(page, 'Pause');
  await expect.poll(stateOf(page)).toBe('suspended');
  const place = await position.inputValue();
  await expect.poll(inMemory).toBe(2);

  await page.clock.runFor('05:00');
  await expect.poll(inMemory).toBe(0);
  await expect(position).toHaveValue(place);
  const { length } = await blocksOf(page);
  await press(page, 'Play');
  await hears(page, 0, 0.5);
  expect(Number(await position.inputValue())).toBeGreaterThanOrEqual(Number(place));
  const after = (await blocksOf(page)).slice(length);
  expect(Math.max(...after.map(({ left }) => left))).toBe(0); // it did not begin anew
  expect(largestStep(after)).toBeLessThan(CLICK);
  await expect.poll(inMemory).toBe(2);
});
