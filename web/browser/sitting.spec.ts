import { expect, type Page } from '@playwright/test';

import { test } from './app';
import {
  blocksOf,
  BOTH,
  comesTo,
  hears,
  hold,
  LEFT,
  open,
  press,
  RIGHT,
  stateOf,
  track,
} from './music';

const clock = (page: Page) => page.getByRole('timer', { name: 'Session clock' });

test('the clock counts what sounds: no wait for a track, no pause, and a fade once', async ({
  page,
}) => {
  const [short, next] = [
    { ...LEFT, length: 2.5 },
    { ...RIGHT, length: 2.5 },
  ];
  await open(page, [short, next]);
  const left = await hold(page, short);
  await expect(clock(page)).toHaveText('0:00:00');
  await press(page, 'Play');
  await left.asked;
  await comesTo(page, 1.2);
  await expect(clock(page)).toHaveText('0:00:00');

  left.letGo();
  await expect(clock(page)).toHaveText(/0:00:0[3-9]/, { timeout: 15_000 }); // two fades later
  await press(page, 'Pause');
  await expect.poll(stateOf(page)).toBe('suspended');
  const blocks = await blocksOf(page);
  const length = (blocks.at(-1)?.time ?? NaN) - (blocks.at(-2)?.time ?? NaN);
  const sounded = length * blocks.filter(({ left, right }) => Math.max(left, right) > 0.001).length;
  const counted = () =>
    page.evaluate(() => {
      const kept = JSON.parse(localStorage.getItem('syntone.sitting') ?? '{}') as object;
      return 'played' in kept ? kept.played : undefined;
    });
  await expect.poll(async () => Math.abs(Number(await counted()) - sounded)).toBeLessThan(0.1);
});

test('a sitting goes on after a reload, and ends after 30 minutes paused, the page open or not', async ({
  page,
}) => {
  await page.clock.install();
  await open(page, [LEFT]);
  await press(page, 'Play');
  await expect(clock(page)).toHaveText(/0:00:0[2-9]/);
  await page.reload(); // in the middle of the sound
  await expect(clock(page)).toHaveText(/0:00:0[1-9]/);
  await expect(page.getByText('paused')).toBeVisible();
  const played = (await clock(page).textContent()) ?? '';

  await page.clock.fastForward('29:00');
  await page.reload();
  await expect(clock(page)).toHaveText(played);
  await page.clock.fastForward('01:01');
  await expect(clock(page)).toHaveText('0:00:00');

  await press(page, 'Play');
  await expect(page.getByText('this sitting')).toBeVisible();
  await expect(clock(page)).toHaveText(/0:00:0[1-9]/);
  await page.goto('/library');
  await page.clock.fastForward('29:00');
  await page.goto('/listen');
  await expect(clock(page)).toHaveText(/0:00:0[1-9]/);
  await page.goto('/library');
  await page.clock.fastForward('31:00');
  await page.goto('/listen');
  await expect(clock(page)).toHaveText('0:00:00');
});

test('a new sitting has a new history, and its first track is the one that was there', async ({
  page,
}) => {
  const previous = page.getByRole('button', { name: 'Previous' });
  await page.clock.install();
  await open(page, [LEFT, RIGHT, BOTH]);
  await press(page, 'Play');
  await press(page, 'Next');
  await hears(page, 0, 0.5);
  await press(page, 'Pause');
  await expect.poll(stateOf(page)).toBe('suspended');
  await page.clock.runFor(1000); // the last of the sound is counted

  await page.clock.fastForward('29:00');
  await expect(previous).toBeEnabled();
  await page.clock.fastForward('01:01');
  await expect(clock(page)).toHaveText('0:00:00');
  await expect(previous).toBeDisabled();
  await page.keyboard.press('ArrowLeft');
  await expect(track(page)).toHaveText('right');
  await press(page, 'Play');
  await hears(page, 0, 0.5);
  await press(page, 'Next');
  await expect(previous).toBeEnabled();
});
