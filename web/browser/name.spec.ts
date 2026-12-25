import { expect, type Page } from '@playwright/test';

import { test } from './app';
import { catchFades, holdAt, settle } from './motion';
import { BOTH, LEFT, open, press, RIGHT, track } from './music';

/** How much is seen of each text on Listen, 0 to 1, where there is one like that. */
const seen = (page: Page, text: string) =>
  page
    .getByRole('main')
    .getByText(text, { exact: true })
    .evaluateAll((parts) =>
      parts.map((part) => {
        let opacity = 1;
        for (let at: Element | null = part; at; at = at.parentElement) {
          opacity *= Number(getComputedStyle(at).opacity);
        }
        return Number(opacity.toFixed(2));
      }),
    );

const [CALM, WARM, LAST] = [
  { ...LEFT, category: 'Electronic' },
  { ...RIGHT, category: 'Classical' },
  { ...BOTH, category: 'Cinematic' },
];

test.beforeEach(({ page }) => catchFades(page));

test('after a press the name and the chips fade into the next ones in a second', async ({
  page,
}) => {
  await open(page, [CALM, WARM, LAST]);
  expect(await seen(page, 'left')).toEqual([1]);
  await press(page, 'Next');
  await expect(track(page)).toHaveText('right'); // at once
  expect(await holdAt(page, 250)).toEqual([4000, 1000, 1000]); // the first is the background
  for (const [before, now] of [
    ['left', 'right'],
    ['Electronic', 'Classical'],
  ] as const) {
    expect(await seen(page, before)).toEqual([0.75]);
    expect(await seen(page, now)).toEqual([0.25]);
  }

  // A press before that is over: the one that came goes from where it was, and there are never more than two.
  await press(page, 'Next');
  await expect(track(page)).toHaveText('both');
  expect((await seen(page, 'right'))[0] ?? 0).toBeLessThanOrEqual(0.25);
  expect(await seen(page, 'left')).toEqual([]);
  await settle(page);
  await expect.poll(() => seen(page, 'right')).toEqual([]);
  expect(await seen(page, 'both')).toEqual([1]);

  await press(page, 'Like');
  await expect(page.getByRole('button', { name: 'Like', pressed: true })).toBeVisible();
  expect(await seen(page, 'both')).toEqual([1]);
});

test('at the end of a track they fade as long as its sound does', async ({ page }) => {
  const length = 6; // so half of that is the fade
  await open(page, [
    { ...CALM, length },
    { ...WARM, length },
  ]);
  await press(page, 'Play');
  await expect(track(page)).toHaveText('right', { timeout: 15_000 });
  expect(await holdAt(page, 1500)).toEqual([4000, 3000, 3000]);
  expect(await seen(page, 'left')).toEqual([0.5]);
  expect(await seen(page, 'right')).toEqual([0.5]);
});

test('with Reduce Motion the next name is there at once, alone', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, [CALM, WARM]);
  await press(page, 'Next');
  await expect(track(page)).toHaveText('right');
  expect(await seen(page, 'right')).toEqual([1]);
  await expect.poll(() => seen(page, 'left')).toEqual([]);
});
