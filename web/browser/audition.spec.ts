import { once } from 'node:events';
import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';

import { expect, type Page } from '@playwright/test';

import type { AuditionTrack, Verdict } from '../src/audition/rule';
import { test } from './app';
import { card, cards, judge, panel, said, toJudge } from './audition';
import { gainOf, peaksOf } from './gains';
import { type Key, pressKeys } from './keyboard';
import { bar, playOffline, rendered } from './music';

test.use({ music: 'a sample to judge' });

const current = (page: Page) => page.locator('[aria-current="true"]');
const heard = (page: Page, count: string) =>
  expect(page.getByRole('main').locator('header')).toHaveText(`Audition${count} heard`);
const key = (page: Page, name: string) =>
  panel(page).getByRole('button', { name: new RegExp(`^${name}`) });

/** The verdicts that the server has on these tracks. */
const saved = (page: Page, tracks: AuditionTrack[]) => async () => {
  const now = await toJudge(
    page,
    tracks.map(({ id }) => id),
  );
  return now.map(({ verdict }) => verdict);
};

/** The audition with the first six tracks of the sample library, all new. The tests of a worker share it. */
async function open(page: Page) {
  for (const id of SAMPLE) await judge(page, id, 'new');
  const [last] = (await toJudge(page)).slice(-1);
  if (last) await judge(page, last.id, 'kept');
  const tracks = await toJudge(page);
  expect(tracks).toHaveLength(6);
  await page.goto('/make/audition');
  await expect(cards(page)).toHaveCount(6);
  return tracks;
}
const SAMPLE = [
  '20260301-090000-electronic',
  '20260301-090100-electronic',
  '20260301-090200-classical',
  '20260301-090300-classical',
  '20260301-090400-electronic',
  '20260301-090500-cinematic',
  '20260301-090600-cinematic',
];

test('six tracks are judged by key, and Z takes back every verdict in turn', async ({ page }) => {
  const tracks = await open(page);
  const names = tracks.map(({ name }) => name);
  const [first = '', second = '', third = ''] = names;
  await expect(page.getByRole('link', { name: 'Make', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await heard(page, '0 of 6');
  await expect(cards(page)).toContainText(names);
  await expect(card(page, first)).toContainText('Electronic · Steady120 bpm · 0:12NEW');
  await expect(panel(page)).toContainText(`${first}ElectronicSteady120 bpmfrom Glass grid, edited`);

  const verdicts: Verdict[] = [];
  for (const [pressed, verdict] of [
    ['l', 'liked'],
    ['k', 'kept'],
    ['x', 'not for me'],
    ['X', 'not for me'], // with Caps Lock
    ['k', 'kept'],
    ['l', 'liked'],
  ] as const) {
    await expect(current(page)).toContainText(names[verdicts.length] ?? '');
    await page.keyboard.press(pressed);
    verdicts.push(verdict);
    await expect(cards(page)).toContainText(names.map((_, i) => verdicts[i] ?? 'NEW'));
    await heard(page, `${String(verdicts.length)} of 6`);
  }
  await expect.poll(saved(page, tracks)).toEqual(verdicts);
  await expect(panel(page).getByRole('heading')).toHaveText('No track is new');
  await expect(current(page)).toHaveCount(0);
  await expect(bar(page)).not.toContainText(third); // it left the library

  for (const name of names.toReversed()) {
    await page.keyboard.press('z');
    verdicts.pop();
    await expect(cards(page)).toContainText(names.map((_, i) => verdicts[i] ?? 'NEW'));
    await expect(current(page)).toContainText(name);
  }
  await expect.poll(saved(page, tracks)).toEqual(names.map(() => 'new'));
  await page.keyboard.press('z');
  await expect(current(page)).toContainText(first);

  // As quick as can be: it ends as it was pressed.
  for (const pressed of ['x', 'z', 'x', 'k', 'z']) await page.keyboard.press(pressed);
  await expect.poll(saved(page, tracks)).toEqual(['not for me', 'new', 'new', 'new', 'new', 'new']);
  await expect(current(page)).toContainText(second);
});

test('on a Cyrillic keyboard its keys count by their place', async ({ page }) => {
  const [first = '', second = '', third = ''] = (await open(page)).map(({ name }) => name);
  const judging: [Key, string, string][] = [
    [['д', 'KeyL'], first, 'liked'],
    [['л', 'KeyK'], second, 'kept'],
    [['ч', 'KeyX'], third, 'not for me'],
  ];
  for (const [pressed, name, verdict] of judging) {
    await expect(current(page)).toContainText(name);
    await pressKeys(page, pressed);
    await expect(card(page, name)).toContainText(verdict);
  }
  await pressKeys(page, ['я', 'KeyZ']);
  await expect(card(page, third)).toContainText('NEW');
  await expect(current(page)).toContainText(third);
  await pressKeys(page, ['т', 'KeyN']);
  await expect(current(page)).not.toContainText(third);
  await expect(bar(page).getByRole('button', { name: 'Like' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});

test('after leaving halfway and a restart, the tracks that were not judged are still new', async ({
  page,
  server,
}) => {
  const names = (await open(page)).map(({ name }) => name);
  await page.keyboard.press('l');
  await page.keyboard.press('x');
  await page.keyboard.press('k');
  await expect.poll(async () => (await toJudge(page)).length).toBe(3);

  await page.getByRole('link', { name: 'Listen' }).click();
  await server.restart();
  await page.goto('/make/audition');

  await expect(cards(page)).toContainText(names.slice(3));
  await expect(cards(page)).toContainText(['NEW', 'NEW', 'NEW']);
  await expect(current(page)).toContainText(names[3] ?? '');
  await expect(key(page, 'Undo')).toHaveAttribute('aria-disabled', 'true');
});

/** Another way to the server, on which the first verdict gets no answer. */
async function wayWithoutAnswer(url: string) {
  const asked: string[] = [];
  const way = createServer((from, to) => {
    const isVerdict = from.method === 'PUT' && from.url?.endsWith('/verdict');
    if (isVerdict) asked.push(from.url ?? '');
    const isHeld = isVerdict && asked.length === 1;
    const { method, headers } = from;
    const on = request(new URL(from.url ?? '', url), { method, headers }, (answer) => {
      if (isHeld) return;
      to.writeHead(answer.statusCode ?? 500, answer.headers);
      answer.pipe(to);
    });
    on.on('error', () => to.destroy());
    from.pipe(on);
  });
  await once(way.listen(0, '127.0.0.1'), 'listening');
  const close = () => {
    way.closeAllConnections();
    way.close();
  };
  return { url: `http://127.0.0.1:${String((way.address() as AddressInfo).port)}`, asked, close };
}

test('when the tab is closed right after some verdicts, all of them are saved', async ({
  page,
  context,
  server,
}) => {
  const tracks = await open(page);
  const way = await wayWithoutAnswer(server.url);
  const other = await context.newPage();
  await other.goto(`${way.url}/make/audition`);
  await expect(cards(other)).toHaveCount(6);
  for (const pressed of 'xkl') await other.keyboard.press(pressed);
  await expect.poll(() => way.asked.length).toBe(3);
  await card(other, tracks[0]?.name ?? '').click();
  await other.keyboard.press('k'); // it waits for the answer to the first
  await card(other, tracks[1]?.name ?? '').click();
  await other.keyboard.press('x');
  await expect.poll(() => way.asked.length).toBe(4);
  await other.close();

  await expect
    .poll(saved(page, tracks))
    .toEqual(['kept', 'not for me', 'liked', 'new', 'new', 'new']);
  await expect.poll(() => way.asked.length).toBe(5);
  way.close();
});

test('a card and Next new choose the track, and a visit to another page leaves the undo', async ({
  page,
}) => {
  const [first = '', second = '', third = ''] = (await open(page)).map(({ name }) => name);
  await card(page, third).click();
  await expect(panel(page).getByRole('heading')).toHaveText(third);
  await key(page, 'Not for me').click();
  await page.keyboard.press('n');
  await page.keyboard.press('n');
  await expect(current(page)).not.toContainText(third);

  await page.getByRole('link', { name: 'Library' }).click();
  await expect(page.getByRole('main', { name: 'Library' })).toBeAttached();
  await page.keyboard.press('z'); // it is a key of the audition only
  await page.goBack();
  await expect(cards(page)).toHaveCount(5); // it was judged before this visit
  await expect(current(page)).toContainText(first);
  await key(page, 'Next new').click();
  await expect(current(page)).toContainText(second);

  await key(page, 'Undo').click();
  await expect(cards(page)).toHaveCount(6);
  await expect(current(page)).toContainText(third);
  await expect(current(page)).toContainText('NEW');
});

test('its keys win over those of the player, wherever the focus is', async ({ page }) => {
  await open(page);
  const like = bar(page).getByRole('button', { name: 'Like' });
  const places = [
    like,
    page.getByRole('slider', { name: 'Volume' }),
    page.getByRole('link', { name: 'Listen' }),
    key(page, 'Keep'),
    cards(page).last(),
  ];
  for (const [index, place] of places.entries()) {
    await place.focus();
    await page.keyboard.press('l');
    await heard(page, `${String(index + 1)} of 6`);
    await expect(place).toBeFocused();
  }
  for (const pressed of 'zzzzz') await page.keyboard.press(pressed);
  await heard(page, '0 of 6');
  await expect(like).toHaveAttribute('aria-pressed', 'false');
  // The others are still the player's.
  await page.keyboard.press('2');
  await expect(bar(page).getByRole('button', { name: 'Low' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('with a modifier, held down, in a text field or behind a dialog they are no press', async ({
  page,
}) => {
  await open(page);
  for (const pressed of ['Control+l', 'Meta+k', 'Alt+x', 'Shift+K']) {
    await page.keyboard.press(pressed);
  }
  await heard(page, '0 of 6');
  await page.keyboard.down('k');
  await page.keyboard.down('k');
  await page.keyboard.up('k');
  await heard(page, '1 of 6');

  await page.getByRole('main').evaluate((main) => {
    main.append(document.createElement('textarea'), document.createElement('dialog'));
  });
  await page.getByRole('textbox').pressSequentially('lkxzn');
  await expect(page.getByRole('textbox')).toHaveValue('lkxzn');
  await page.locator('dialog').evaluate((dialog: HTMLDialogElement) => {
    dialog.showModal();
  });
  for (const pressed of 'lkxzn') await page.keyboard.press(pressed);
  await heard(page, '1 of 6');
});

test('no press loses the focus', async ({ page }) => {
  await open(page);
  await key(page, 'Like').focus();
  for (let time = 0; time < 7; time++) await page.keyboard.press('Enter');
  await heard(page, '6 of 6');
  await expect(key(page, 'Like')).toBeFocused();
  await expect(key(page, 'Like')).toHaveAttribute('aria-disabled', 'true');
  await key(page, 'Undo').focus();
  for (let time = 0; time < 7; time++) await page.keyboard.press('Enter');
  await heard(page, '0 of 6');
  await expect(key(page, 'Undo')).toBeFocused();
  await cards(page).nth(3).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('x');
  await heard(page, '1 of 6');
  await expect(cards(page).nth(3)).toBeFocused();
});

test('a verdict that is given in the bar shows on its card, and is not one to undo', async ({
  page,
}) => {
  await open(page);
  const name = (await bar(page).locator('div').nth(1).locator('div').first().textContent()) ?? '';
  const here = (await current(page).textContent()) ?? '';
  await bar(page).getByRole('button', { name: 'Like' }).click();
  await expect(card(page, name)).toContainText('liked');
  await expect(key(page, 'Undo')).toHaveAttribute('aria-disabled', 'true');
  await expect(current(page)).toContainText(here.slice(0, 5)); // it does not move on

  await bar(page).getByRole('button', { name: 'Like' }).click();
  await expect(card(page, name)).toContainText('kept');
  await bar(page).getByRole('button', { name: 'Not for me' }).click();
  await bar(page).getByRole('button', { name: 'Remove?' }).click();
  await expect(card(page, name)).toContainText('not for me');
});

test('Undo leaves a track as it is that was liked in the Mac app since, and says so', async ({
  page,
}) => {
  const [first, second] = await open(page);
  if (!first || !second) throw new Error('there are six');
  await page.keyboard.press('k');
  await page.keyboard.press('k');
  await expect.poll(async () => (await toJudge(page)).length).toBe(4);
  await judge(page, first.id, 'liked');

  await page.keyboard.press('z');
  await expect(current(page)).toContainText(second.name);
  await expect(current(page)).toContainText('NEW');
  await page.keyboard.press('z');

  await expect(said(page)).toHaveText(
    `${first.name} was liked since, so nothing was taken back. That Undo is used up.`,
  );
  await expect(current(page)).toContainText(first.name);
  await expect(current(page)).toContainText('liked');
  await expect(key(page, 'Undo')).toHaveAttribute('aria-disabled', 'true');
  expect((await toJudge(page, [first.id])).find(({ id }) => id === first.id)?.verdict).toBe(
    'liked',
  );
});

test('a verdict that cannot be saved is said, and its card is new again', async ({ page }) => {
  const [first = ''] = (await open(page)).map(({ name }) => name);
  await page.route('/api/tracks/*/verdict', (route) => route.fulfill({ status: 500 }));
  await page.keyboard.press('l');
  await expect(said(page)).toHaveText(
    `The verdict on ${first} was not saved. Syntone answered with the error 500.`,
  );
  await expect(card(page, first)).toContainText('NEW');

  await page.unroute('/api/tracks/*/verdict');
  await card(page, first).click();
  await page.keyboard.press('l');
  await expect(card(page, first)).toContainText('liked');
  await expect(said(page)).toHaveCount(0);
});

test('a track that starts inside its audio pulses on its beats from the first moment', async ({
  page,
  context,
}) => {
  const tracks = await open(page);
  const { id, name } = tracks.find(({ mood }) => mood === 'Driving') ?? {};
  if (!id || !name) throw new Error('the sample library has no driving track');
  const [from, seconds, sampleRate] = [4, 6, 44_100];
  /** What is heard of the track from there on, with this strength of the pulse. */
  const render = async (page: Page, strength: string) => {
    await playOffline(page, { sampleRate, seconds: seconds + 1 });
    await page.goto('/make/audition');
    await card(page, name).click();
    await bar(page).getByRole('button', { name: strength }).click(); // for the mood of this one
    await expect(
      page.getByRole('main').getByRole('slider', { name: `Position in ${name}` }),
    ).toHaveValue('0');
    // The next one waits for its end already, so that the third start is the one after this.
    await page.waitForFunction(() => (window as { starts?: unknown[] }).starts?.length === 2);
    await page
      .getByRole('main')
      .getByRole('slider', { name: `Position in ${name}` })
      .fill(String(from));
    const { starts, left } = await rendered(page, { starts: 3, only: 2 });
    const first = Math.round((starts[2] ?? NaN) * sampleRate);
    return left.subarray(first, first + seconds * sampleRate);
  };
  const plain = await render(await context.newPage(), 'Off');
  const pulsed = await render(page, 'High');
  const beats = (await (await page.request.get(`/api/tracks/${id}/beats`)).json()) as number[];

  const peaks = peaksOf(gainOf(pulsed, plain, sampleRate), 0.625).map((time) => from + time);
  const heard = beats.filter((beat) => beat > from + 0.1 && beat < from + seconds - 0.1);
  expect(heard.length).toBeGreaterThan(8);
  const off = heard.filter((beat) => !peaks.some((peak) => Math.abs(peak - beat) < 0.002));
  expect(off, 'beats without a peak').toEqual([]);
});
