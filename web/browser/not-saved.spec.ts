import { expect, type Page } from '@playwright/test';

import type { Selection } from '../src/player/selection';
import { test } from './app';
import { goTo, names, removed } from './libraryPage';
import {
  audioOf,
  bar,
  blocksOf,
  BOTH,
  CLICK,
  clockOf,
  comesTo,
  control,
  gate,
  hears,
  holdSound,
  largestStep,
  LEFT,
  longestSilence,
  notice,
  ok,
  open,
  press,
  RIGHT,
  stateOf,
  type Tone,
  track,
  wav,
} from './music';

/** What the server does not take is told where it was pressed: docs/design/spec.md, sections 2 and 4.1. */

test.use({ music: 'sample' });

const like = (page: Page) => page.getByRole('button', { name: 'Like', exact: true });
const everything = (page: Page, tracks: string) =>
  expect(control(page)).toHaveText(`Everything ${tracks}`);
const LAST = 'The last choice was not saved.';

/** From here on the server takes nothing at these addresses, or with `free` it says so only then. */
async function refuse(page: Page, address: string, free?: Promise<void>) {
  await page.route(address, async (route) => {
    await free;
    await route.fulfill({ status: 500 });
  });
}

/** Both steps of *not for me*, on Listen. */
async function remove(page: Page) {
  await press(page, 'Not for me');
  await press(page, 'Remove?');
}

/**
 * Opens with these, plays the first, and has a refusal of *not for me* ready, that comes at `letGo`. The audio of those
 * that are `gone` is not there.
 */
async function playing(
  page: Page,
  tones: Tone[],
  { selection, gone = [] }: { selection?: Partial<Selection>; gone?: Tone[] } = {},
) {
  await open(page, tones, selection);
  for (const tone of gone) {
    await page.route(audioOf(tone), (route) => route.fulfill({ status: 404 }));
  }
  const { free, letGo } = gate();
  await refuse(page, '/api/tracks/left/not-for-me', free);
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  return letGo;
}

test('a like that is refused goes back and is told on Listen, and in its row', async ({ page }) => {
  await open(page, [LEFT, RIGHT]);
  await refuse(page, '/api/tracks/*/liked');
  await like(page).click();
  await expect(notice(page)).toHaveText('left was not saved.');
  await expect(like(page)).toHaveAttribute('aria-pressed', 'false');
  await press(page, 'Next');
  await like(page).click();
  await expect(notice(page)).toHaveText('left and another track were not saved.');

  await goTo(page, 'Library');
  await expect(names(page)).toHaveText(['leftNot saved', 'rightNot saved']);
  await expect(notice(page)).toHaveText('left and another track were not saved.');
  await expect(page.getByRole('alert').filter({ hasText: 'saved' })).toHaveCount(1); // said once
  await ok(page).click();
  await expect(notice(page)).toBeEmpty();
  await expect(names(page)).toHaveText(['left', 'right']);
});

test('a pulse that is refused goes back, a selection stays, and both are told', async ({
  page,
}) => {
  await open(page, [LEFT, { ...RIGHT, mood: 'Steady' }]);
  const pulse = (name: string) => page.getByRole('button', { name, exact: true });
  await refuse(page, '/api/moods/*/pulse');
  await pulse('High').click();
  await expect(notice(page)).toHaveText(LAST);
  await expect(pulse('Off')).toHaveAttribute('aria-pressed', 'true');
  await ok(page).click();
  await expect(notice(page)).toBeEmpty();

  let isTaken = false;
  await page.route('/api/player/selection', (route) =>
    isTaken ? route.fallback() : route.fulfill({ status: 500 }),
  );
  const choose = async (name: string) => {
    await control(page).click();
    await page.getByRole('button', { name, exact: true }).click();
  };
  await choose('Any, Steady, 1 track');
  await expect(notice(page)).toHaveText(LAST);
  await expect(control(page)).toHaveText('Steady 1 track');
  await expect(track(page)).toHaveText('right');

  // Chosen once more it is saved once more.
  isTaken = true;
  await choose('Any, Steady, 1 track');
  await expect(notice(page)).toBeEmpty();
  await expect(track(page)).toHaveText('right');
});

test('not for me is heard before it is saved, and refused, the track is there to go back to', async ({
  page,
}) => {
  const letGo = await playing(page, [LEFT, RIGHT]);
  await remove(page);
  await expect(track(page)).toHaveText('right');
  await everything(page, '1 track');
  await hears(page, 0, 0.5);
  await expect(notice(page)).toBeEmpty();

  letGo();
  await expect(notice(page)).toHaveText('left was not saved.');
  await everything(page, '2 tracks');
  await expect(track(page)).toHaveText('right');
  const blocks = await blocksOf(page);
  expect(longestSilence(blocks)).toBeLessThan(0.01);
  expect(largestStep(blocks)).toBeLessThan(CLICK);
  await press(page, 'Previous');
  await hears(page, 0.5, 0);
  await expect(track(page)).toHaveText('left');
  await expect(notice(page)).toHaveText('left was not saved.');
});

test('the only track plays again when its not for me was refused', async ({ page }) => {
  const letGo = await playing(page, [LEFT]);
  await remove(page);
  await expect(track(page)).toHaveText('No tracks yet');
  await expect.poll(stateOf(page)).toBe('suspended');
  letGo();
  await expect(track(page)).toHaveText('left');
  await hears(page, 0.5, 0);
  await expect(notice(page)).toHaveText('left was not saved.');
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  expect(largestStep(await blocksOf(page))).toBeLessThan(CLICK);
});

test('so it does when the refusal comes while it fades out', async ({ page }) => {
  const letGo = await playing(page, [LEFT]);
  const sound = await holdSound(page, 0.4, 0);
  await remove(page);
  await sound.isHeld();
  letGo();
  await expect(notice(page)).toHaveText('left was not saved.');
  await expect(track(page)).toHaveText('left');
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  const held = await clockOf(page);
  await sound.goesOn();
  await comesTo(page, held + 2); // longer than the fade, at whose end the sound would have stopped
  await hears(page, 0.5, 0);
  expect(largestStep(await blocksOf(page))).toBeLessThan(CLICK);
});

test('it stays silent when it was paused before, or the media keys have paused it since', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const { mediaSession } = navigator;
    const set = mediaSession.setActionHandler.bind(mediaSession);
    mediaSession.setActionHandler = (action, does) => {
      if (action === 'pause') Object.assign(window, { pause: does });
      set(action, does);
    };
  });
  const letGo = await playing(page, [LEFT]);
  await remove(page);
  await expect(track(page)).toHaveText('No tracks yet');
  await page.evaluate(() => {
    (window as unknown as { pause: () => void }).pause();
  });
  letGo();
  await expect(track(page)).toHaveText('left');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
  await remove(page); // and now it is paused when it is removed
  await expect(track(page)).toHaveText('left');
  await expect(notice(page)).toHaveText('left was not saved.');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
  await expect.poll(stateOf(page)).toBe('suspended');
});

test('removed while it was paused, it plays again when Space was pressed since', async ({
  page,
}) => {
  const letGo = await playing(page, [LEFT]);
  await press(page, 'Pause');
  await expect.poll(stateOf(page)).toBe('suspended');
  await remove(page);
  await expect(track(page)).toHaveText('No tracks yet');
  await page.keyboard.press(' ');
  letGo();
  await expect(track(page)).toHaveText('left');
  await hears(page, 0.5, 0);
  await expect(notice(page)).toHaveText('left was not saved.');
});

test('a refusal starts no other track: one of a selection that was chosen meanwhile', async ({
  page,
}) => {
  const letGo = await playing(page, [LEFT, { ...RIGHT, mood: 'Steady' }], {
    selection: { mood: 'Calm' },
  });
  await remove(page);
  await expect.poll(stateOf(page)).toBe('suspended');
  await control(page).click();
  await page.getByRole('button', { name: 'Any, Steady, 1 track' }).click();
  await expect(track(page)).toHaveText('right');
  letGo();
  await expect(notice(page)).toHaveText('left was not saved.');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
  await expect(track(page)).toHaveText('right');
  expect(await stateOf(page)()).toBe('suspended');
});

test('nor one that has come into the library meanwhile', async ({ page }) => {
  const letGo = await playing(page, [LEFT, { ...RIGHT, removed_at: '2026-12-25T12:00:00Z' }]);
  await remove(page);
  await expect.poll(stateOf(page)).toBe('suspended');
  await goTo(page, 'Library');
  await press(page, 'Not for me 2');
  await press(page, 'Bring back right');
  await expect(bar(page)).toContainText('right');
  letGo();
  await expect(notice(page)).toHaveText('left was not saved.');
  await expect(bar(page)).toContainText('right');
  await expect(bar(page).getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
  expect(await stateOf(page)()).toBe('suspended');
});

test('the one that was refused is current again and can be played: it is not said that none can', async ({
  page,
}) => {
  await open(page, [LEFT, RIGHT]);
  const { free, letGo } = gate();
  await refuse(page, '/api/tracks/*/not-for-me', free);
  await page.route('/api/tracks/right/audio', (route) => route.fulfill({ status: 404 }));
  await press(page, 'Play');
  await expect(notice(page)).toHaveText('right cannot be played.');
  await press(page, 'Pause');
  await remove(page);
  await expect(notice(page)).toHaveText('None of these tracks can be played.');
  letGo();
  await expect(track(page)).toHaveText('left');
  await expect(notice(page)).toHaveText('right cannot be played. left was not saved.');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
});

test('nor does it start one that could not be played, and can be since', async ({ page }) => {
  await open(page, [LEFT, RIGHT]);
  const { free, letGo } = gate();
  await refuse(page, '/api/tracks/left/not-for-me', free);
  let isThere = false;
  await page.route('/api/tracks/right/audio', (route) =>
    isThere ? route.fallback() : route.fulfill({ status: 404 }),
  );
  await press(page, 'Play');
  await expect(notice(page)).toHaveText('right cannot be played.');
  await remove(page);
  await expect(notice(page)).toHaveText('None of these tracks can be played.');
  isThere = true;
  await like(page).click(); // after any change it is tried again
  await expect(notice(page)).toBeEmpty();
  letGo();
  await expect(notice(page)).toHaveText('left was not saved.');
  await expect(track(page)).toHaveText('right');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
});

test('when none of the others can be played, the one that was refused plays again', async ({
  page,
}) => {
  await open(page, [LEFT, RIGHT]);
  const { free, letGo } = gate();
  await refuse(page, '/api/tracks/*/not-for-me', free);
  await page.route('/api/tracks/right/audio', (route) => route.fulfill({ status: 404 }));
  await press(page, 'Play');
  await expect(notice(page)).toHaveText('right cannot be played.');
  await remove(page);
  await expect(notice(page)).toHaveText('None of these tracks can be played.');
  letGo();
  await expect(track(page)).toHaveText('left');
  await hears(page, 0.5, 0);
  await expect(notice(page)).toHaveText('right cannot be played. left was not saved.');
});

const NONE = 'None of these tracks can be played.';

for (const [what, pressed] of [
  ['Next', (page: Page) => press(page, 'Next')],
  [
    'another place in the track',
    (page: Page) =>
      page
        .getByRole('slider', { name: /^Position in/ })
        .first()
        .press('ArrowRight'),
  ],
  ['Not for me of one that cannot be played', remove],
] as const) {
  test(`so it does when this was pressed since the music had stopped: ${what}`, async ({
    page,
  }) => {
    const gone = [RIGHT, BOTH, { ...BOTH, name: 'last' }];
    const letGo = await playing(page, [LEFT, ...gone], { gone });
    await remove(page);
    await expect(notice(page)).toHaveText(NONE);
    await expect.poll(stateOf(page)).toBe('suspended');
    const tried = page.waitForRequest('/api/tracks/*/audio');
    await pressed(page);
    await tried;
    await expect(notice(page)).toHaveText(NONE);
    letGo();
    await hears(page, 0.5, 0);
    await expect(track(page)).toHaveText('left');
    await expect(notice(page)).toContainText('left was not saved.');
  });
}

test('nor is it forgotten for one that came meanwhile and is gone again', async ({ page }) => {
  const letGo = await playing(page, [LEFT, { ...RIGHT, removed_at: '2026-12-25T12:00:00Z' }]);
  await remove(page);
  await expect.poll(stateOf(page)).toBe('suspended');
  await goTo(page, 'Library');
  await press(page, 'Not for me 2');
  await press(page, 'Bring back right');
  await expect(bar(page)).toContainText('right');
  await press(page, 'Not for me right');
  await press(page, 'Remove? right');
  await expect(bar(page)).not.toContainText('right');
  letGo();
  await expect(bar(page)).toContainText('left');
  await hears(page, 0.5, 0);
});

test('one that could not be played and can be by the time of the refusal waits for Play', async ({
  page,
}) => {
  const letGo = await playing(page, [LEFT, RIGHT], { gone: [RIGHT] });
  await expect(notice(page)).toHaveText('right cannot be played.');
  await remove(page);
  await expect(notice(page)).toHaveText(NONE);
  await expect.poll(stateOf(page)).toBe('suspended');
  await page.unroute(audioOf(RIGHT));
  await page.route(audioOf(RIGHT), (route) => route.fulfill({ body: wav(RIGHT) }));
  letGo();
  await expect(notice(page)).toHaveText('left was not saved.'); // the other one was tried, and can be played
  await expect(track(page)).toHaveText('right');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
  expect(await stateOf(page)()).toBe('suspended');
  await press(page, 'Previous');
  await expect(track(page)).toHaveText('left');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
});

test('in Library the track is in the list at the press, and brought back from there before the answer', async ({
  page,
}) => {
  await open(page, [LEFT, RIGHT, BOTH]);
  await goTo(page, 'Library');
  const { free, letGo } = gate();
  const sent: string[] = [];
  await page.route('/api/tracks/*/not-for-me', async (route) => {
    const method = route.request().method();
    if (method === 'PUT') await free;
    sent.push(method);
    await route.fallback();
  });
  await press(page, 'Not for me left');
  await press(page, 'Remove? left');
  await expect(names(page)).toHaveText(['right', 'both']);
  await press(page, 'Not for me 1');
  await expect(removed(page)).toHaveText(['left']);
  await expect(bar(page)).toContainText('right');
  await press(page, 'Bring back left');
  letGo();
  await expect(names(page)).toHaveText(['left', 'right', 'both']);
  expect(sent).toEqual(['PUT', 'DELETE']);
  await expect(notice(page)).toBeEmpty();
});

for (const key of ['Enter', 'Space']) {
  test(`after OK by ${key} the focus is at the control beside it, and no other is pressed`, async ({
    page,
  }) => {
    await open(page, [LEFT, RIGHT]);
    await refuse(page, '/api/tracks/*/liked');
    const pressOK = async () => {
      await expect(notice(page)).toHaveText('left was not saved.');
      await ok(page).focus();
      for (const to of ['Tab', 'Shift+Tab']) await page.keyboard.press(to);
      await expect(ok(page)).toBeFocused();
      await page.keyboard.down(key);
      await page.keyboard.down(key); // held down
      await page.keyboard.up(key);
      await expect(notice(page)).toBeEmpty();
    };
    await like(page).click();
    await pressOK();
    await expect(control(page)).toBeFocused();
    await expect(control(page)).toHaveAttribute('aria-expanded', 'false');

    await goTo(page, 'Library');
    await press(page, 'Like left');
    await pressOK();
    const previous = bar(page).getByRole('button', { name: 'Previous' });
    await expect(previous).toBeFocused();
    await expect(bar(page)).toContainText('left');
  });
}
