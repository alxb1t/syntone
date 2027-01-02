import { expect, type Page, type Route } from '@playwright/test';

import { test } from './app';
import { useTestFonts } from './fonts';
import { goTo, names } from './libraryPage';
import {
  audioOf,
  bar,
  BOTH,
  control,
  give,
  hears,
  hold,
  LEFT,
  levelOf,
  noChance,
  notice,
  ok,
  open,
  press,
  record,
  RIGHT,
  stateOf,
  type Tone,
  track,
} from './music';

/** The notice tells what went wrong with the music: spec.md, section 4.1. */

test.use({ music: 'sample' });

const isPaused = async (page: Page) => {
  await expect.poll(stateOf(page)).toBe('suspended');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
};

/** From here on the audio of this track is not there, or whatever `status` says, until it is mended. */
async function spoil(page: Page, tone: Tone, status = 404) {
  let isSpoilt = true;
  await page.route(audioOf(tone), (route) =>
    isSpoilt ? route.fulfill({ status }) : route.fallback(),
  );
  return () => {
    isSpoilt = false;
  };
}

test('a track whose file is gone is named before the next one plays, until OK', async ({
  page,
}) => {
  await open(page, [LEFT, RIGHT, BOTH]);
  await expect(notice(page)).toBeEmpty();
  await spoil(page, LEFT);
  const right = await hold(page, RIGHT);
  await press(page, 'Play');
  await right.asked;
  await expect(notice(page)).toHaveText('left cannot be played.');
  right.letGo();
  await hears(page, 0, 0.5);
  await expect(track(page)).toHaveText('right');
  await expect(notice(page)).toHaveText('left cannot be played.');

  await ok(page).click();
  await expect(notice(page)).toBeEmpty();
  await expect(ok(page)).toHaveCount(0);
});

test('one that was to be the next is named while the current one plays, until it can be played', async ({
  page,
}) => {
  await open(page, [LEFT, RIGHT, BOTH]);
  let isDamaged = true;
  await page.route(audioOf(RIGHT), (route) =>
    isDamaged ? route.fulfill({ body: 'no audio' }) : route.fallback(),
  );
  await press(page, 'Play');
  await expect(notice(page)).toHaveText('right cannot be played.');
  await expect(track(page)).toHaveText('left');
  await hears(page, 0.5, 0);

  isDamaged = false;
  await goTo(page, 'Library');
  await expect(notice(page)).toHaveText('right cannot be played.');
  await press(page, 'Play right');
  await hears(page, 0, 0.5);
  await expect(notice(page)).toBeEmpty();
});

test('a track that is played from its row and cannot be is named there and above the bar', async ({
  page,
}) => {
  await open(page, [LEFT, RIGHT, BOTH]);
  await spoil(page, BOTH);
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await goTo(page, 'Library');
  await press(page, 'Play both');
  await expect(notice(page)).toHaveText('both cannot be played.');
  await expect(names(page)).toHaveText(['left', 'right', 'bothCannot be played']);
  await hears(page, 0, 0.5);

  // It is the notice's OK that the row goes by too.
  await ok(page).click();
  await expect(names(page)).toHaveText(['left', 'right', 'both']);
  await press(page, 'Play both');
  await expect(notice(page)).toHaveText('both cannot be played.');

  // And once it is not in the library any more, there is nothing to say of it.
  await press(page, 'Not for me both');
  await press(page, 'Remove? both');
  await expect(names(page)).toHaveText(['left', 'right']);
  await expect(notice(page)).toBeEmpty();
});

test('when none can be played it says so, and Play tries again', async ({ page }) => {
  await open(page, [LEFT, RIGHT, BOTH]);
  const mend = [await spoil(page, LEFT), await spoil(page, RIGHT), await spoil(page, BOTH)];
  await press(page, 'Play');
  await expect(notice(page)).toHaveText('None of these tracks can be played.');
  await expect(ok(page)).toHaveCount(0);
  await isPaused(page);
  await goTo(page, 'Library');
  await expect(notice(page)).toHaveText('None of these tracks can be played.');

  for (const one of mend) one();
  await press(page, 'Play');
  await expect.poll(async () => Math.max(...(await levelOf(page)()))).toBeGreaterThan(0.29);
  await expect(notice(page)).not.toContainText('None');
});

test('it is not said beside a track that came since and can be played', async ({ page }) => {
  await open(page, [LEFT, { ...RIGHT, removed_at: '2026-12-25T12:00:00Z' }]);
  await spoil(page, LEFT);
  await press(page, 'Play');
  await expect(notice(page)).toHaveText('None of these tracks can be played.');
  await goTo(page, 'Library');
  await press(page, 'Not for me 1');
  await press(page, 'Bring back right');
  await expect(bar(page)).toContainText('right');
  await expect(notice(page)).toHaveText('left cannot be played.');
  await isPaused(page);
});

test('nor when there is no track left', async ({ page }) => {
  await open(page, [LEFT]);
  await spoil(page, LEFT);
  await press(page, 'Play');
  await expect(notice(page)).toHaveText('None of these tracks can be played.');
  await give(page, []); // another app has taken it out
  await press(page, 'High'); // after a change of its own the page reads the library again
  await expect(track(page)).toHaveText('No tracks yet');
  await expect(notice(page)).toBeEmpty();
});

test('a server that is away for a while takes no fault from the tracks', async ({
  page,
  server,
}) => {
  await open(page, [LEFT, RIGHT]);
  await spoil(page, LEFT);
  await spoil(page, RIGHT);
  await press(page, 'Play');
  await expect(notice(page)).toHaveText('None of these tracks can be played.');
  const isUnanswered = (route: Route) => route.abort();
  await server.restart(async () => {
    await page.route('/api/tracks/*/audio', isUnanswered);
    await expect(page.getByText('Syntone does not answer')).toBeVisible(); // in the pill
    await expect(notice(page)).toHaveText('None of these tracks can be played.');
    // After any change they are tried once more.
    const tried = [LEFT, RIGHT].map((tone) =>
      page.waitForEvent('requestfailed', (request) => request.url().endsWith(audioOf(tone))),
    );
    await press(page, 'Like');
    await Promise.all(tried);
    await goTo(page, 'Library');
    await expect(notice(page)).toHaveText('None of these tracks can be played.');
  });
  await page.unroute('/api/tracks/*/audio', isUnanswered);
  await expect(page.getByText('GPU idle')).toBeVisible();
  await expect(names(page)).toHaveText(['leftCannot be played', 'rightCannot be played']);
  await expect(notice(page)).toHaveText('None of these tracks can be played.');
});

test('a failure of the server names no track, also when it answers', async ({ page }) => {
  await open(page, [LEFT, RIGHT]);
  const mend = [await spoil(page, LEFT, 500), await spoil(page, RIGHT, 500)];
  await press(page, 'Play');
  await expect(notice(page)).toHaveText('None of these tracks can be played.');
  await goTo(page, 'Library');
  await expect(names(page)).toHaveText(['left', 'right']);

  for (const one of mend) one();
  await press(page, 'Play');
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await expect(notice(page)).toBeEmpty();
});

for (const [status, text] of [
  [500, 'None of these tracks can be played.'],
  [404, 'left cannot be played.'],
] as const) {
  test(`a row that is played while nothing matches the selection, and fails with ${String(status)}, is told`, async ({
    page,
  }) => {
    await noChance(page);
    await record(page);
    await give(page, [LEFT, RIGHT], { favourites: true });
    await page.goto('/listen');
    await expect(track(page)).toHaveText('Nothing in Favourites');
    const mend = await spoil(page, LEFT, status);
    await goTo(page, 'Library');
    await press(page, 'Play left');
    await expect(notice(page)).toHaveText(text);
    await expect.poll(stateOf(page)).toBe('suspended');
    mend();
    await press(page, 'Play left');
    await hears(page, 0.5, 0);
    await expect(notice(page)).toBeEmpty();
  });
}

test('while the server is away no track is named, and when the music stops by that, the server is', async ({
  page,
  server,
}) => {
  const steady = { ...RIGHT, mood: 'Steady' };
  await open(page, [LEFT, steady], { mood: 'Calm' });
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  const isUnanswered = (route: Route) => route.abort();
  await server.restart(async () => {
    await page.route('/api/tracks/*/audio', isUnanswered);
    await expect(page.getByText('Syntone does not answer')).toBeVisible(); // in the pill
    await expect(notice(page)).toBeEmpty(); // the music goes on
    await control(page).click();
    await page.getByRole('button', { name: 'Any, Steady, 1 track' }).click();
    await expect(notice(page)).toHaveText('Syntone does not answer.');
    await expect(ok(page)).toHaveCount(0);
    await isPaused(page);
    // Play takes the sentence away until the track has been tried again: here, for as long as it is held.
    const again = await hold(page, steady);
    await press(page, 'Play');
    await again.asked;
    await expect(notice(page)).toBeEmpty();
    again.letGo();
    await expect(notice(page)).toHaveText('Syntone does not answer.');
    await goTo(page, 'Library');
    await expect(notice(page)).toHaveText('Syntone does not answer.');
    await expect(names(page)).toHaveText(['left', 'right']);
  });

  // It answers again: that is not said any more, and no track is said to have been at fault.
  await expect(notice(page)).toBeEmpty();
  await page.unroute('/api/tracks/*/audio', isUnanswered);
  await press(page, 'Play');
  await hears(page, 0, 0.5);
  await expect(notice(page)).toBeEmpty();
});

test('when the library breaks while the music plays, and it stops by that, the server’s own sentence says why', async ({
  page,
}) => {
  const steady = { ...RIGHT, mood: 'Steady' };
  await open(page, [LEFT, steady], { mood: 'Calm' });
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  const detail = `The music folder /${'afolderwithalongname'.repeat(8)} is not there. Put it back.`;
  const isGone = (route: Route) => route.fulfill({ status: 503, json: { detail } });
  for (const address of ['/api/session', '/api/tracks/*/audio']) await page.route(address, isGone);
  await expect(page.getByText('the session cannot be read')).toBeVisible(); // in the pill
  await expect(notice(page)).toBeEmpty(); // the music goes on
  await control(page).click();
  await page.getByRole('button', { name: 'Any, Steady, 1 track' }).click();
  await expect(notice(page)).toHaveText(detail);
  await expect(ok(page)).toHaveCount(0);
  await isPaused(page);
  await goTo(page, 'Library');
  await expect(notice(page)).toHaveText(detail);
  await expect(names(page)).toHaveText(['left', 'right']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1360);

  for (const address of ['/api/session', '/api/tracks/*/audio'])
    await page.unroute(address, isGone);
  await expect(notice(page)).toBeEmpty();
  await press(page, 'Play');
  await hears(page, 0, 0.5);
  await expect(notice(page)).toBeEmpty();
});

test('when the server was quit just before Play, it is not first said that no track can be played', async ({
  page,
}) => {
  await open(page, [LEFT]);
  await expect(page.getByText('GPU idle')).toBeVisible();
  const said = page.evaluate(
    () =>
      new Promise<(string | null)[]>((resolve) => {
        const alert = document.querySelector('[role="alert"]');
        const said: (string | null)[] = [];
        new MutationObserver(() => {
          said.push(alert?.textContent ?? null);
          if (said.at(-1)?.includes('answer')) resolve(said);
        }).observe(document.body, { childList: true, subtree: true, characterData: true });
      }),
  );
  await page.route('/api/**', (route) => route.abort());
  await press(page, 'Play');
  expect((await said).filter(Boolean)).toEqual(['Syntone does not answer.']);
});

for (const width of [1024, 1440]) {
  test(`at ${String(width)} it has a place of its own, and covers no control`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await noChance(page);
    const name = 'The long corridor behind the second light';
    const long = { ...LEFT, name };
    const many = Array.from({ length: 30 }, (_, i) => ({ ...RIGHT, name: `t${String(i)}` }));
    await give(page, [long, ...many]);
    await page.goto('/listen');
    await useTestFonts(page);
    const box = async (part: ReturnType<Page['locator']>) => {
      const box = await part.boundingBox();
      if (!box) throw new Error('it is not on the page');
      return { ...box, bottom: box.y + box.height, right: box.x + box.width };
    };
    const around = notice(page).locator('..');
    const before = [await box(control(page)), await box(page.getByRole('timer'))];
    await spoil(page, long);
    await press(page, 'Play');
    await expect(notice(page)).toHaveText(`${name} cannot be played.`);

    const clock = await box(page.getByRole('timer'));
    const there = await box(around);
    expect(there.y).toBeGreaterThan((await box(control(page))).bottom);
    expect(there.bottom).toBeLessThan(clock.y);
    expect(there.right).toBeLessThan((await box(page.getByRole('group', { name: 'Pulse' }))).x);
    // What is above and under it makes room, less than half of the height of a button.
    expect(Math.abs((await box(control(page))).y - (before[0]?.y ?? NaN))).toBeLessThan(22);
    expect(Math.abs(clock.y - (before[1]?.y ?? NaN))).toBeLessThan(22);

    await goTo(page, 'Library');
    await expect(bar(page)).toBeVisible();
    expect((await box(around)).bottom).toBeLessThan((await box(bar(page))).y);
    expect(await box(bar(page))).toMatchObject({ bottom: 800, height: 72 });
    // At the end of the page nothing is behind it, and what gets the focus comes out from there.
    await page.evaluate(() => {
      scrollTo(0, document.body.scrollHeight);
    });
    expect((await box(page.getByRole('main'))).bottom).toBeLessThanOrEqual(
      (await box(around)).y + 0.5,
    );
    await page.evaluate(() => {
      scrollTo(0, 0);
    });
    const like = page.getByRole('button', { name: 'Like t20' });
    await like.focus();
    expect((await box(like)).bottom).toBeLessThan((await box(around)).y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}
