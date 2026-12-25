import { expect, type Locator, type Page, type Route } from '@playwright/test';

import type { AuditionNews } from '../src/audition/api';
import type { AuditionTrack, Verdict } from '../src/audition/audition';
import { test } from './app';
import { useTestFonts } from './fonts';
import { differences, openFrame } from './frames';
import { answerMake, NEWS } from './makeServer';
import { bar, gate, give, LEFT, noChance } from './music';
import { FAILED } from './sessions';

const track = (
  name: string,
  kind: string,
  tempo: number,
  length: number,
  verdict: Verdict = 'new',
): AuditionTrack => {
  const [category = '', mood = ''] = kind.split(' · ');
  const preset = 'Glass grid';
  return {
    id: name,
    name,
    category,
    mood,
    tempo,
    length,
    loudness: null,
    preset,
    edited: true,
    verdict,
  };
};

/** The sample data of frame 14. */
const DRAWN = [
  track('Harbor Lamp', 'Cinematic · Calm', 72, 302),
  track('Ash and Amber', 'Cinematic · Calm', 72, 311),
  track('Thin Wire', 'Electronic · Steady', 96, 297),
  track('Second Grid', 'Electronic · Steady', 96, 300),
  track('Pale Relay', 'Electronic · Steady', 96, 306),
  track('Even Hands', 'Classical · Calm', 60, 314),
];
const MADE: AuditionNews['session'] = {
  made: 6,
  clock: 668,
  cost: 0.04,
  released_at: new Date(2026, 11, 25, 14, 21).toISOString(),
};

/** The audition of these tracks, all in the library, after the session that made them. */
async function openAudition(page: Page, tracks: AuditionTrack[], made = MADE) {
  const drawn = FAILED.session && { ...FAILED.session, cost: 0.04, seen: true };
  const session = made && drawn;
  const new_tracks = tracks.filter(({ verdict }) => verdict === 'new').length;
  await answerMake(page, { news: { ...NEWS, session, new_tracks } });
  await noChance(page);
  await give(
    page,
    tracks.map(({ name, category, mood }) => ({ ...LEFT, name, category, mood, length: 80 })),
  );
  const verdicts = new Map(tracks.map(({ id, verdict }) => [id, verdict]));
  await page.route(/\/api\/audition/, (route) => {
    const now = tracks.map((track) => ({ ...track, verdict: verdicts.get(track.id) }));
    return route.fulfill({ json: { tracks: now, session: made } });
  });
  await page.route('/api/tracks/*/verdict', (route) => {
    const id = decodeURIComponent(route.request().url().split('/').at(-2) ?? '');
    verdicts.set(id, JSON.parse(route.request().postData() ?? '') as Verdict);
    return route.fulfill({ status: 204 });
  });
  await page.goto('/make/audition');
  await expect(page.getByRole('region', { name: 'Now auditioning' })).toBeVisible();
  await useTestFonts(page);
}

test('the audition looks as frame 14 draws it, to the pixel', async ({ page }, info) => {
  await page.setViewportSize({ width: 1360, height: 900 });
  await openFrame(page, '14-web-make-audition.html');
  // Where spec.md, section 3, overrules the frame: the text of every button has weight 600; and where frame 16, which
  // has the parts, does: a key cap has weight 400.
  await page.addStyleTag({
    content: `
      .vb { font-weight: 600 !important }
      .key { font-weight: 400 !important }
    `,
  });
  const drawn = await page.screenshot({ path: info.outputPath('drawn.png') });

  await openAudition(page, DRAWN);
  // What can stay in sight has a layer of its own, where Chrome draws round edges in other greys.
  await page.addStyleTag({ content: 'section { position: static !important }' });
  await bar(page).getByRole('button', { name: 'Medium' }).click();
  await page.getByRole('slider', { name: 'Volume' }).fill('62');
  await page.keyboard.press('l');
  await page.keyboard.press('k');
  await expect(page.getByText('playing', { exact: true })).toBeVisible();
  const place = page.getByRole('slider', { name: 'Position in Thin Wire' });
  const all = { name: 'all of it', x: 0, y: 0, width: 1360, height: 900 };
  await expect(async () => {
    await place.fill('52');
    await page.evaluate(() => {
      (document.activeElement as HTMLElement).blur();
    });
    await page.mouse.move(0, 0);
    const built = await page.screenshot({ path: info.outputPath('built.png') });
    await expect(place).toHaveValue('52', { timeout: 1 }); // it has not gone on meanwhile
    expect(await differences(page, drawn, built, [all])).toEqual([]);
  }).toPass({ timeout: 20_000 });
});

/** So many, of which the first ones are judged. */
const many = (count: number, judged = 0) =>
  Array.from({ length: count }, (_, i) => {
    const verdict = i < judged ? 'kept' : 'new';
    return track(`Track ${String(i + 1)}`, 'Electronic · Steady', 96, 300, verdict);
  });
const panel = (page: Page) => page.getByRole('region', { name: 'Now auditioning' });
const current = (page: Page) => page.locator('main [aria-current="true"]');
const boxOf = async (part: Locator) => {
  const box = await part.boundingBox();
  if (!box) throw new Error('it is not on the page');
  return box;
};

test('however many cards there are, the current one and its buttons are both in sight', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await openAudition(page, many(45, 20));
  for (const pressed of ['', 'k', 'n', 'n', 'n', 'n', 'n', 'n', 'ArrowLeft', 'z']) {
    if (pressed) await page.keyboard.press(pressed);
    const [card, buttons] = [await boxOf(current(page)), await boxOf(panel(page))];
    expect(card.y).toBeGreaterThanOrEqual(0);
    expect(card.y + card.height).toBeLessThan(buttons.y);
    expect(buttons.y + buttons.height).toBeLessThanOrEqual(768 - 72);
  }
  // Also a card that is reached by Tab.
  await page.getByRole('button', { name: 'Track 45' }).focus();
  const [last, buttons] = [
    await boxOf(page.getByRole('button', { name: 'Track 45' })),
    await boxOf(panel(page)),
  ];
  expect(last.y + last.height).toBeLessThan(buttons.y);
});

test('a card is as wide with one track as with six', async ({ page }) => {
  await openAudition(page, many(1));
  expect((await boxOf(current(page))).width).toBe(182);
});

test('at 1024 a long name breaks, and nothing is wider than the page', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  const name = 'Averyveryverylongnamewithoutanyspace and the second light behind it';
  await openAudition(page, [track(name, 'Electronic · Steady', 96, 300), ...many(5)]);
  await expect(panel(page).getByRole('heading')).toHaveText(name);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1024);
  const [card, title] = [await boxOf(current(page)), await boxOf(current(page).getByText(name))];
  expect(title.x + title.width).toBeLessThanOrEqual(card.x + card.width);
});

test('with none new there is nothing to press but Make more, and with no track at all too', async ({
  page,
}) => {
  await openAudition(page, many(2, 2));
  await expect(page.getByRole('banner').getByRole('link', { name: 'GPU idle' })).toBeVisible();
  await expect(panel(page).getByRole('heading')).toHaveText('No track is new');
  await expect(panel(page).getByRole('button', { disabled: false })).toHaveText(['Make more']);
  // A judged one can be heard again, and Make more stays.
  await page.getByRole('button', { name: 'Track 1' }).click();
  await expect(panel(page).getByRole('heading')).toHaveText('Track 1');
  await expect(panel(page).getByRole('button', { name: 'Make more' })).toBeVisible();

  await openAudition(page, [], null);
  await expect(page.getByRole('main').locator('header')).toHaveText('Audition');
  await expect(panel(page).getByRole('button', { disabled: false })).toHaveText(['Make more']);
  await panel(page).getByRole('button', { name: 'Make more' }).click();
  await expect(page.getByRole('main', { name: 'Make' })).toBeVisible();
});

test('without an answer of the server the page says so, and comes when there is one', async ({
  page,
}) => {
  await openAudition(page, DRAWN);
  const away = (route: Route) => route.abort();
  await page.route(/\/api\/audition/, away);
  await page.keyboard.press('k'); // it is asked again then
  await expect(page.getByRole('alert')).toHaveText(
    'Syntone does not answer. This is what it said last.',
  );
  await page.reload();
  await expect(page.getByRole('alert')).toHaveText('Syntone does not answer.');
  await expect(panel(page)).toHaveCount(0);
  await page.unroute(/\/api\/audition/, away);
  await expect(panel(page).getByRole('heading')).toHaveText('Ash and Amber');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

/** Make's page, or another, with a session that has just made all of its batch. */
async function openAfterSession(page: Page, address: string) {
  await openAudition(page, DRAWN);
  const { said } = await answerMake(page);
  const tracks = FAILED.session?.tracks.map((track) => ({
    ...track,
    state: 'made' as const,
    is_new: true,
  }));
  const session = FAILED.session && {
    ...FAILED.session,
    ending: 'done' as const,
    why: null,
    tracks: tracks ?? [],
  };
  said.news = { ...NEWS, session, new_tracks: 6 };
  const answer = gate();
  await page.route('/api/session/1/seen', async (route) => {
    await answer.free;
    said.news = { ...said.news, session: session && { ...session, seen: true } };
    await route.fulfill({ json: said.news });
  });
  await page.goto('/library');
  await page.goto(address);
  return answer;
}
const go = (page: Page, name: string) =>
  page.getByRole('navigation').getByRole('link', { name, exact: true }).click();

test('Back from an audition that opened by itself leads to where Make was opened from', async ({
  page,
}) => {
  const answer = await openAfterSession(page, '/listen');
  answer.letGo();
  await go(page, 'Make');
  await expect(page).toHaveURL(/make\/audition$/);
  await page.goBack();
  await expect(page).toHaveURL(/listen$/);
  await page.goForward();
  await expect(page).toHaveURL(/make\/audition$/);
  await go(page, 'Make');
  await expect(page.getByRole('region', { name: '6 tracks are new' })).toBeVisible();
  await expect(page).toHaveURL(/make$/);
});

test('the audition takes no page away that was opened meanwhile', async ({ page }) => {
  const answer = await openAfterSession(page, '/make');
  await expect(page.getByRole('list', { name: 'Session' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Done' })).toHaveCount(0); // it does not flash up
  await go(page, 'Listen');
  const answered = page.waitForResponse('/api/session/1/seen');
  answer.letGo();
  await answered;
  await page.waitForTimeout(200);
  await expect(page).toHaveURL(/listen$/);
  await go(page, 'Make');
  await expect(page.getByRole('region', { name: '6 tracks are new' })).toBeVisible();
  await expect(page).toHaveURL(/make$/);
});
