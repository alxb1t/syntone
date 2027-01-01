import { expect, type Page } from '@playwright/test';

import { test } from './app';
import { bar, give, hears, noChance, press, record, type Tone } from './music';

const ONE: Tone = { name: 'one', level: [0.5, 0], length: 100, category: 'Cinematic' };
const TWO: Tone = { name: 'two', level: [0, 0.5], length: 80, mood: 'Steady' };

interface Session {
  /** What the page does for each key. */
  keys: Partial<Record<MediaSessionAction, MediaSessionActionHandler | null>>;
  position?: MediaPositionState;
  /** The element that plays along: without one the browser gives a page no keys. */
  silence?: HTMLMediaElement;
}

/** Writes down what the page tells the browser of its media session. */
const watch = (page: Page) =>
  page.addInitScript(() => {
    const told: Session = { keys: {} };
    Object.assign(window, { told });
    const { mediaSession } = navigator;
    const [act, place] = [
      mediaSession.setActionHandler.bind(mediaSession),
      mediaSession.setPositionState.bind(mediaSession),
    ];
    mediaSession.setActionHandler = (action, does) => {
      told.keys[action] = does;
      act(action, does);
    };
    mediaSession.setPositionState = (state) => {
      told.position = state;
      place(state);
    };
    // eslint-disable-next-line @typescript-eslint/unbound-method -- it is called with its own `this` below
    const { play } = HTMLMediaElement.prototype;
    HTMLMediaElement.prototype.play = function () {
      told.silence = this;
      return play.call(this);
    };
  });

/** What macOS shows of the page. */
const shown = (page: Page) =>
  page.evaluate(() => {
    const { metadata, playbackState } = navigator.mediaSession;
    const { position, silence } = (window as unknown as { told: Session }).told;
    return {
      title: metadata?.title,
      artist: metadata?.artist,
      state: playbackState,
      length: position?.duration,
      isHeld: silence ? !silence.paused && !silence.muted && silence.volume === 1 : undefined,
    };
  });

/** A press of this key, as the browser hands it on. */
const key = (page: Page, action: MediaSessionAction, seekTime?: number) =>
  page.evaluate(
    ([action, seekTime]) => {
      (window as unknown as { told: Session }).told.keys[action]?.({ action, seekTime });
    },
    [action, seekTime] as const,
  );

test('from the first Play on the media keys are the page’s, and show and do what its buttons do', async ({
  page,
}) => {
  await watch(page);
  await noChance(page);
  await record(page);
  await give(page, [ONE, TWO]);
  await page.goto('/library');
  await expect(bar(page)).toContainText('one');
  expect(await shown(page)).toMatchObject({ title: undefined, state: 'none', isHeld: undefined });

  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await expect
    .poll(() => shown(page))
    .toEqual({
      title: 'one',
      artist: 'Cinematic · Calm',
      state: 'playing',
      length: 100,
      isHeld: true,
    });

  await key(page, 'nexttrack');
  await hears(page, 0, 0.5);
  await expect.poll(() => shown(page)).toMatchObject({ title: 'two', length: 80, isHeld: true });

  await key(page, 'pause');
  await expect(bar(page).getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await expect.poll(() => shown(page)).toMatchObject({ state: 'paused', isHeld: false });

  await key(page, 'previoustrack');
  await key(page, 'play');
  await hears(page, 0.5, 0);
  await key(page, 'seekto', 50);
  await expect(page.getByRole('slider', { name: 'Position in one' })).toHaveAttribute(
    'aria-valuetext',
    /^0:5\d of 1:40$/,
  );
});

test('the tab has the name of the place and the app, and its icon', async ({ page }) => {
  await page.goto('/library');
  await expect(page).toHaveTitle('Library – Syntone');
  const icon = await page.locator('link[rel=icon]').getAttribute('href');
  const answer = await page.request.get(icon ?? '');
  expect(answer.ok()).toBe(true);
  expect(answer.headers()['content-type']).toContain('image/svg+xml');
});
