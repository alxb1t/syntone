import { expect, type Page, type Route } from '@playwright/test';

import { track as newTrack } from '../src/audition/fakeTracks';
import type { Selection } from '../src/player/selection';
import { test } from './app';
import { answerAudition, card, panel, said } from './audition';
import { countDecoded } from './decoded';
import {
  audioOf,
  bar,
  blocksOf,
  CLICK,
  clockOf,
  comesTo,
  control,
  fromOutside,
  gate,
  give,
  hears,
  hold,
  holdSound,
  largestStep,
  LEFT,
  levelOf,
  longestSilence,
  noChance,
  notice,
  press,
  record,
  stateOf,
  type Tone,
  track as onListen,
} from './music';

/** The music, on the left. */
const MUSIC: Tone = { ...LEFT, name: 'music' };
const OTHER: Tone = { ...LEFT, name: 'other', level: [0.4, 0] };

/** New ones, on the right. Before 0:45 they are at 0.05, which is not to be heard. */
const fresh = (name: string, level: number): Tone => ({
  name,
  level: [0, 0.05],
  later: { from: 44.9, level: [0, level] },
  length: 100,
  mood: 'Steady',
});
const ONE = fresh('one', 0.5);
const TWO = fresh('two', 0.4);
const THREE = fresh('three', 0.3);
/** One that ends soon: the next one takes its turn after half of it. */
const short = (name: string, level: number): Tone => ({ name, level: [0, level], length: 6 });

interface Given {
  music?: Tone[];
  judge?: Tone[];
  selection?: Partial<Selection>;
}

/** The app with this music and these new tracks, all in its library. What is said of a track is kept. */
async function openAt(page: Page, address: string, { music, judge, selection }: Given = {}) {
  const news = judge ?? [ONE, TWO, THREE];
  const all = [...(music ?? [MUSIC, OTHER]), ...news];
  const library = [...all];
  await noChance(page);
  await record(page);
  await give(page, library, selection);
  const tracks = news.map(({ name, length, mood = 'Calm' }) => ({
    ...newTrack(name),
    length,
    mood,
  }));
  await answerAudition(page, tracks, null, (verdicts) => {
    const left = all.map((tone) => {
      const verdict = verdicts.get(tone.name);
      const removed_at = verdict === 'not for me' ? '2026-12-25T12:00:00Z' : undefined;
      return { ...tone, liked: tone.liked ?? verdict === 'liked', removed_at };
    });
    library.splice(0, library.length, ...left);
  });
  await page.goto(address);
  await expect(address === '/listen' ? onListen(page) : panel(page)).toBeVisible();
}

const link = (page: Page, name: string) =>
  page.getByRole('navigation').getByRole('link', { name, exact: true }).click();
/** From another place, without a reload, as a link of the page does. */
const toAudition = async (page: Page) => {
  await page.evaluate(() => {
    history.pushState(null, '', '/make/audition');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(panel(page)).toBeVisible();
};

/** That of the audition: the music has its own in the player bar. */
const scrub = (page: Page) => page.getByRole('main').getByRole('slider', { name: /^Position in/ });
const isAt = (page: Page, name: string) =>
  expect(panel(page).getByRole('heading')).toHaveText(name);
/** What the panel, the card and the bar say of the track that plays. */
async function plays(page: Page, name: string) {
  await isAt(page, name);
  await expect(card(page, name)).toContainText('playing');
  await expect(page.getByText('playing', { exact: true })).toHaveCount(1);
  await expect(panel(page).getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(bar(page)).toContainText(`${name}Audition · Electronic`);
}
const placeOf = async (page: Page) => Number(await scrub(page).inputValue());
/** The bar has gone on from this place with the sound, and no further than that can have come since then. */
async function goesOn(page: Page, from: number, since: number) {
  await expect.poll(() => placeOf(page)).toBeGreaterThan(from);
  const gone = (await placeOf(page)) - from;
  expect(gone).toBeLessThanOrEqual((await clockOf(page)) - since);
}
const timeOf = async (page: Page) => (await blocksOf(page)).at(-1)?.time ?? NaN;
/** Nothing clicked. */
async function wasClean(page: Page) {
  expect(largestStep(await blocksOf(page))).toBeLessThan(CLICK);
}
/**
 * The music is back after this time without a click, and past its first second, which is softer. It has to be fetched and
 * decoded again, so when it comes depends on the machine. Then it only fades in so that it does not click.
 */
async function isBack(page: Page, after: number) {
  await hears(page, 0.5, 0);
  const since = (blocks: Awaited<ReturnType<typeof blocksOf>>, from: number) =>
    blocks.filter(({ time }) => time > from);
  const begins = since(await blocksOf(page), after).find(({ left }) => left > 0.01)?.time ?? NaN;
  await comesTo(page, begins + 0.5);
  const blocks = since(await blocksOf(page), after);
  expect(Math.min(...since(blocks, begins + 0.05).map(({ left }) => left))).toBeGreaterThan(0.4);
  expect(largestStep(blocks)).toBeLessThan(CLICK);
}
/**
 * From the audition to Listen, and until the music is there, which has to be fetched and decoded again. The player does
 * with it at once what it will: if it were to play by itself, it does so now.
 */
async function leaveForMusic(page: Page, decoded: () => Promise<number>) {
  const before = await decoded();
  const beats = page.waitForResponse('/api/tracks/music/beats');
  const music = await hold(page, MUSIC);
  await link(page, 'Listen');
  await music.asked;
  await beats;
  music.letGo();
  await expect.poll(decoded).toBe(before + 1);
  await expect(onListen(page)).toHaveText('music');
}
/** The player is paused, and not for a moment only, when all that could start it has come. */
async function isPaused(page: Page) {
  await expect(page.getByText('paused')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  await expect.poll(stateOf(page)).toBe('suspended');
}
/** Nothing clicked, and the sound never stopped. */
async function wentOn(page: Page) {
  await wasClean(page);
  expect(longestSilence(await blocksOf(page))).toBeLessThan(0.01);
}

test('the music goes on until a press; then the new tracks sound, each from 0:45', async ({
  page,
}) => {
  await openAt(page, '/listen');
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await toAudition(page);
  await isAt(page, 'one');
  await expect(bar(page)).toContainText('musicElectronic · Calm');
  await expect(card(page, 'one')).not.toContainText('playing');
  await expect(panel(page).getByRole('button', { name: 'Play' })).toBeVisible();
  await expect(scrub(page)).toHaveValue('45');
  await expect(panel(page)).toContainText('0:451:40');
  await expect(panel(page)).toContainText('the next new track, which starts 45 seconds in.');
  expect(await levelOf(page)()).toEqual([0.5, 0]);

  let pressed = await clockOf(page);
  await page.keyboard.press('Space');
  await plays(page, 'one');
  await hears(page, 0, 0.5);
  await goesOn(page, 45, pressed);
  await expect(bar(page)).toContainText('oneAudition · Electronic · Steady');

  await page.keyboard.press('k');
  await plays(page, 'two');
  await hears(page, 0, 0.4);
  pressed = await clockOf(page);
  await page.keyboard.press('ArrowRight');
  await plays(page, 'three');
  await hears(page, 0, 0.3);
  await goesOn(page, 45, pressed);
  await page.keyboard.press('ArrowLeft');
  await plays(page, 'two');
  await bar(page).getByRole('button', { name: 'Previous' }).click();
  await plays(page, 'one'); // a judged one too
  await hears(page, 0, 0.5);
  await expect(bar(page).getByRole('button', { name: 'Previous' })).toBeDisabled();
  await bar(page).getByRole('button', { name: 'Next' }).click();
  await plays(page, 'two');
  await card(page, 'one').click();
  await hears(page, 0, 0.5);
  await page.keyboard.press('z');
  await plays(page, 'one');
  await expect(card(page, 'one')).toContainText('NEW');

  await wentOn(page);
});

test('Space and both big buttons pause the audition and go on with it', async ({ page }) => {
  await openAt(page, '/make/audition');
  const pressed = await clockOf(page);
  await panel(page).getByRole('button', { name: 'Play' }).click();
  await hears(page, 0, 0.5);
  await page.keyboard.press('Space');
  await expect.poll(stateOf(page)).toBe('suspended');
  await expect(page.getByText('playing', { exact: true })).toHaveCount(0);
  const place = await placeOf(page);
  await page.keyboard.press('Space');
  await plays(page, 'one');
  await hears(page, 0, 0.5);
  expect(await placeOf(page)).toBeGreaterThanOrEqual(place);
  await goesOn(page, 45, pressed); // the clock stood still in the pause
  await bar(page).getByRole('button', { name: 'Pause' }).click();
  await expect(panel(page).getByRole('button', { name: 'Play' })).toBeVisible();

  // A press that goes to a track plays it, also from the pause.
  await expect.poll(stateOf(page)).toBe('suspended');
  await page.keyboard.press('l');
  await plays(page, 'two');
  await hears(page, 0, 0.4);
  await wasClean(page);
});

test('afterwards the music goes on with the same track at the same place', async ({ page }) => {
  const music = { ...MUSIC, later: { from: 5, level: [0.2, 0] as [number, number] } };
  // Also on the right, so that only `music` alone is 0.5 and 0.
  const other = { ...OTHER, level: [0.4, 0.1] as [number, number] };
  await openAt(page, '/listen', { music: [other, music] });
  const sound = await holdSound(page, 0.5, 0);
  await press(page, 'Play');
  await hears(page, 0.4, 0.1);
  await press(page, 'Next');
  await expect(onListen(page)).toHaveText('music');
  // After the fade of 1 s: well before that place, and too far to take the start of the track for it.
  await sound.isHeld();
  await toAudition(page);
  const before = await clockOf(page);
  await page.keyboard.press('n');
  const pressed = await clockOf(page);
  await sound.goesOn();
  await hears(page, 0, 0.4);
  await comesTo(page, before + 6); // longer than it takes to that place

  await link(page, 'Listen');
  await expect(onListen(page)).toHaveText('music');
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  // It has to come back first, and then some seconds are left until there.
  await expect.poll(levelOf(page), { intervals: [50], timeout: 15_000 }).toEqual([0.2, 0]);
  await expect(page.getByRole('button', { name: 'Previous' })).toBeEnabled();

  const blocks = await blocksOf(page);
  expect(largestStep(blocks.filter(({ time }) => time < before + 6))).toBeLessThan(CLICK);
  const start = blocks.find(({ left }) => left > 0.42)?.time ?? NaN;
  const back = blocks.find(({ time, left }) => time > before + 5 && left > 0.42)?.time ?? NaN;
  const there = blocks.find(({ time, left }) => time > back + 0.1 && left < 0.21)?.time ?? NaN;
  // It was interrupted between those two, however long the press took, and played on until the other was there.
  expect(before - start + (there - back)).toBeLessThan(5.1);
  expect(pressed - start + (there - back)).toBeGreaterThan(4.9);
  // Nothing of the audition is left.
  const after = blocks.filter(({ time }) => time > back + 0.1);
  expect(Math.max(...after.map(({ right }) => right))).toBe(0);

  await press(page, 'Previous');
  await expect(onListen(page)).toHaveText('other');
});

test('music that was paused is paused afterwards, at its place', async ({ page }) => {
  const music = { ...MUSIC, level: [0.2, 0] as [number, number] };
  music.later = { from: 1, level: [0.5, 0] };
  await openAt(page, '/listen', { music: [music] });
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await press(page, 'Pause');
  await expect.poll(stateOf(page)).toBe('suspended');
  const paused = await clockOf(page);
  await toAudition(page);
  await page.keyboard.press('Space');
  await hears(page, 0, 0.5);
  await link(page, 'Listen');
  await expect(onListen(page)).toHaveText('music');
  await expect(page.getByText('paused')).toBeVisible();
  await expect.poll(stateOf(page)).toBe('suspended');
  const later = (await blocksOf(page)).filter(({ time }) => time > paused + 0.03);
  expect(Math.max(...later.map(({ left }) => left))).toBe(0);

  const from = await clockOf(page);
  await press(page, 'Play');
  await isBack(page, from);
});

test('an audition that was paused when it is left leaves the music paused, at its place', async ({
  page,
}) => {
  const music = { ...MUSIC, level: [0.2, 0] as [number, number] };
  music.later = { from: 1, level: [0.5, 0] };
  const { decoded } = await countDecoded(page);
  await openAt(page, '/listen', { music: [music] });
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await toAudition(page);
  await page.keyboard.press('Space');
  await hears(page, 0, 0.5);
  await page.keyboard.press('Space');
  await expect.poll(stateOf(page)).toBe('suspended');
  const paused = await clockOf(page);

  await expect.poll(decoded).toBe(3); // the music, and two of the new ones
  await leaveForMusic(page, decoded);
  await isPaused(page);

  await press(page, 'Play');
  await isBack(page, paused);
});

test('left at a track that cannot be played, which nobody paused, the music goes on', async ({
  page,
}) => {
  await openAt(page, '/listen');
  await page.route(audioOf(ONE), (route) => route.fulfill({ status: 404 }));
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await toAudition(page);
  await page.keyboard.press('Space');
  await expect(said(page)).toHaveText('one cannot be played.');
  await expect.poll(stateOf(page)).toBe('suspended');
  await link(page, 'Listen');
  await hears(page, 0.5, 0);
});

test('paused before its track turned out not to be playable, it leaves the music paused', async ({
  page,
}) => {
  await openAt(page, '/listen');
  const { free, letGo } = gate();
  await page.route(audioOf(ONE), async (route) => {
    await free;
    await route.fulfill({ status: 404 });
  });
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await toAudition(page);
  await page.keyboard.press('Space');
  await expect(panel(page).getByRole('button', { name: 'Pause' })).toBeVisible();
  await page.keyboard.press('Space');
  await expect(panel(page).getByRole('button', { name: 'Play' })).toBeVisible();
  letGo();
  await expect(said(page)).toHaveText('one cannot be played.');

  // The music is still in memory here, so there is nothing that could come later.
  await link(page, 'Listen');
  await expect(onListen(page)).toHaveText('music');
  await isPaused(page);
  await press(page, 'Play');
  await hears(page, 0.5, 0);
});

test('after the last verdict the music goes on also from a pause, and again after an Undo', async ({
  page,
}) => {
  await openAt(page, '/listen', { judge: [ONE] });
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await toAudition(page);
  await page.keyboard.press('Space');
  await hears(page, 0, 0.5);
  await page.keyboard.press('Space');
  await expect.poll(stateOf(page)).toBe('suspended');
  await page.keyboard.press('k');
  await isAt(page, 'No track is new');
  await hears(page, 0.5, 0);

  await page.keyboard.press('z');
  await plays(page, 'one');
  await hears(page, 0, 0.5);
  await link(page, 'Listen');
  await expect(onListen(page)).toHaveText('music');
  await hears(page, 0.5, 0);
  await wasClean(page);
});

test('the only new track, not for me at the first press, stops as music too', async ({ page }) => {
  await openAt(page, '/listen', { music: [OTHER], judge: [ONE] });
  await press(page, 'Play');
  await hears(page, 0.4, 0);
  await press(page, 'Next');
  await expect(onListen(page)).toHaveText('one');
  await hears(page, 0, 0.05);
  await toAudition(page);
  await page.keyboard.press('x');
  await isAt(page, 'No track is new');
  await expect(bar(page)).toContainText('otherElectronic · Calm');
  await hears(page, 0.4, 0);
  await wentOn(page);

  // Nor does Previous go back to it.
  await bar(page).getByRole('button', { name: 'Previous' }).click();
  await expect(bar(page).getByRole('button', { name: 'Previous' })).toBeDisabled();
  await expect(bar(page)).toContainText('otherElectronic · Calm');
});

test('a track whose not for me was refused can be played as music again', async ({ page }) => {
  await openAt(page, '/listen', { music: [], judge: [ONE] });
  await press(page, 'Play');
  await hears(page, 0, 0.05);
  await toAudition(page);
  for (const address of ['/api/player', '/api/tracks/*/verdict']) {
    await page.route(address, (route) => route.fulfill({ status: 500 }));
  }
  await page.keyboard.press('x');
  await expect(said(page)).toContainText('The verdict on one was not saved.');
  await expect(card(page, 'one')).toContainText('NEW');

  await link(page, 'Listen');
  await expect(onListen(page)).toHaveText('one');
  await press(page, 'Play');
  await hears(page, 0, 0.05);
});

test('an audition before the first press of Play leaves the player as it was', async ({ page }) => {
  await openAt(page, '/make/audition');
  await expect(bar(page)).toContainText('music');
  await page.keyboard.press('l');
  await plays(page, 'two');
  await hears(page, 0, 0.4);
  for (const pressed of 'kx') await page.keyboard.press(pressed);
  await isAt(page, 'No track is new');
  await expect(bar(page)).toContainText('musicElectronic · Calm');
  await expect(bar(page).getByRole('button', { name: 'Play' })).toBeVisible();
  await expect.poll(stateOf(page)).toBe('suspended');
  expect(Math.max(...(await blocksOf(page)).map(({ left }) => left))).toBe(0);

  // Space is the music's now, and Undo takes the audition up again.
  await page.keyboard.press('Space');
  await hears(page, 0.5, 0);
  await page.keyboard.press('z');
  await plays(page, 'three');
  await hears(page, 0, 0.3);
  await wasClean(page);
});

test('while it is dragged the bar starts nothing; then the track goes on there', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const start = Reflect.get(AudioBufferSourceNode.prototype, 'start');
    const starts: number[] = [];
    Object.assign(window, { places: starts });
    AudioBufferSourceNode.prototype.start = function (when = 0, from = 0) {
      if ((this.buffer?.duration ?? 0) > 50) starts.push(from);
      start.call(this, when, from);
    };
  });
  const places = () => page.evaluate(() => (window as unknown as { places: number[] }).places);
  // The thumb rests when the test says so, and not when the machine is slow.
  await page.clock.install();
  const holdTime = async () => {
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 10_000);
  };
  const one = { ...ONE, later: { from: 60, level: [0, 0.5] as [number, number] } };
  await openAt(page, '/make/audition', { judge: [one] });
  await page.keyboard.press('Space');
  await hears(page, 0, 0.05);
  await expect.poll(async () => (await places()).length).toBe(2); // it comes again after itself

  const box = await scrub(page).boundingBox();
  if (!box) throw new Error('there is no bar');
  const at = (share: number) => [box.x + box.width * share, box.y + box.height / 2] as const;
  await page.mouse.move(...at(0.46));
  await holdTime();
  await page.mouse.down();
  for (let share = 0.46; share < 0.8; share += 0.01) {
    await page.mouse.move(...at(share));
    await page.clock.runFor(10);
  }
  await expect(panel(page)).toContainText(/1:(19|20|18)1:40/);
  expect(await places()).toHaveLength(2);
  const dropped = await clockOf(page);
  await page.mouse.up();
  await page.clock.resume();
  await hears(page, 0, 0.5);
  await expect.poll(async () => (await places()).length).toBe(4);
  const [, , sought = NaN] = await places();
  expect(sought).toBeGreaterThan(76);
  expect(sought).toBeLessThan(82);
  await goesOn(page, sought, dropped);
  await plays(page, 'one');

  // Its arrows are its own, and Space is not.
  await scrub(page).focus();
  await holdTime();
  const before = await placeOf(page);
  for (let time = 0; time < 5; time++) await page.keyboard.press('ArrowLeft');
  await page.clock.resume();
  await expect.poll(async () => (await places()).length).toBe(6);
  expect(Math.abs((await places())[4] ?? NaN) - before).toBeLessThan(0);
  await page.keyboard.press('Space');
  await expect.poll(stateOf(page)).toBe('suspended');

  // Sought in the pause it stays paused, at the new place.
  await scrub(page).fill('10');
  await expect(panel(page)).toContainText('0:101:40');
  await page.clock.runFor(300); // the thumb has rested
  await expect(panel(page).getByRole('button', { name: 'Play' })).toBeVisible();
  await expect.poll(stateOf(page)).toBe('suspended');
  const paused = await clockOf(page);
  await page.keyboard.press('Space');
  await hears(page, 0, 0.05);
  await goesOn(page, 10, paused);
  const after = (await blocksOf(page)).filter(({ time }) => time > paused + 0.1);
  expect(Math.max(...after.map(({ right }) => right))).toBeLessThan(0.06);
  await wasClean(page);
});

test('sought at its end, a track goes on into the next new one', async ({ page }) => {
  await openAt(page, '/make/audition');
  await page.keyboard.press('Space');
  await hears(page, 0, 0.5);
  const pressed = await clockOf(page);
  await scrub(page).fill('100');
  await plays(page, 'two');
  await hears(page, 0, 0.4);
  await goesOn(page, 45, pressed);
  await wentOn(page);
});

test('a track that ends goes on into the next new one, and the last one into itself', async ({
  page,
}) => {
  await openAt(page, '/make/audition', { judge: [short('one', 0.5), short('two', 0.3)] });
  await card(page, 'two').click();
  await plays(page, 'two');
  await plays(page, 'one');
  await plays(page, 'two');
  await page.keyboard.press('l');
  await plays(page, 'one');
  const from = await timeOf(page);
  await comesTo(page, from + 4); // it has come again
  await plays(page, 'one');
  await expect(panel(page).getByRole('button', { name: 'Next new' })).toBeDisabled();
  await wentOn(page);
});

test('quick presses while the next track is on its way end where they lead', async ({ page }) => {
  await openAt(page, '/listen');
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await toAudition(page);
  const two = await hold(page, TWO);
  await page.keyboard.press('Space');
  await hears(page, 0, 0.5);
  await page.keyboard.press('l');
  await two.asked;
  await plays(page, 'two');
  for (const pressed of ['x', 'z', 'n', 'ArrowLeft', 'k', 'z', 'x']) {
    await page.keyboard.press(pressed);
  }
  await plays(page, 'three');
  await hears(page, 0, 0.3);
  two.letGo();
  await comesTo(page, (await timeOf(page)) + 1);
  expect(await levelOf(page)()).toEqual([0, 0.3]);

  // Left while a track is on its way, that one is never heard.
  await page.keyboard.press('z');
  await link(page, 'Library');
  await expect(bar(page)).toContainText('musicElectronic · Calm');
  await hears(page, 0.5, 0);
  await comesTo(page, (await timeOf(page)) + 1);
  expect(await levelOf(page)()).toEqual([0.5, 0]);
});

test('left before its first track has come, the audition was never heard', async ({ page }) => {
  await openAt(page, '/listen');
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await toAudition(page);
  const one = await hold(page, ONE);
  await page.keyboard.press('Space');
  await one.asked;
  await page.goBack();
  one.letGo();
  await expect(onListen(page)).toHaveText('music');
  await hears(page, 0.5, 0);
  await comesTo(page, (await timeOf(page)) + 1);
  const blocks = await blocksOf(page);
  expect(Math.max(...blocks.map(({ right }) => right))).toBe(0);
  expect(largestStep(blocks)).toBeLessThan(CLICK);
});

test('a track that cannot be played is said, and can be judged', async ({ page }) => {
  await openAt(page, '/make/audition', { judge: [short('one', 0.5), TWO, THREE] });
  let isThere = false;
  await page.route(audioOf(TWO), (route) =>
    isThere ? route.fallback() : route.fulfill({ status: 404 }),
  );
  await page.keyboard.press('Space');
  await plays(page, 'one');
  await plays(page, 'three'); // it goes past it by itself
  await expect(notice(page)).toHaveText('two cannot be played.');
  // At the bottom of a low window the panel makes room for it.
  await page.setViewportSize({ width: 1360, height: 500 });
  const isAbove = async () => {
    const [above, under] = [
      await panel(page).boundingBox(),
      await notice(page).locator('..').boundingBox(),
    ];
    return above && under && above.y + above.height < under.y;
  };
  await expect.poll(isAbove).toBe(true);

  await card(page, 'two').click();
  await expect(said(page)).toHaveText('two cannot be played.');
  await expect(notice(page)).toBeEmpty(); // it is not said twice
  await isAt(page, 'two');
  await expect(page.getByText('playing', { exact: true })).toHaveCount(0);
  await expect(bar(page)).toContainText('twoAudition');
  await expect(bar(page).getByRole('button', { name: 'Play' })).toBeVisible();
  await expect.poll(stateOf(page)).toBe('suspended');

  await page.keyboard.press('Space');
  await expect(said(page)).toHaveText('two cannot be played.');
  isThere = true;
  await page.keyboard.press('Space');
  await plays(page, 'two');
  await hears(page, 0, 0.4);
  await expect(said(page)).toHaveCount(0);

  isThere = false;
  await page.keyboard.press('n');
  await hears(page, 0, 0.3);
  await page.keyboard.press('ArrowLeft');
  await expect(said(page)).toBeVisible();
  await page.keyboard.press('x');
  await expect(said(page)).toHaveCount(0);
  await plays(page, 'three');
  await hears(page, 0, 0.3);
});

test('the track of the music, not for me in the audition, is not gone on with', async ({
  page,
}) => {
  await openAt(page, '/listen', { music: [], judge: [ONE, TWO] });
  await expect(onListen(page)).toHaveText('one');
  await press(page, 'Play');
  await hears(page, 0, 0.05);
  await toAudition(page);
  await page.keyboard.press('x');
  await hears(page, 0, 0.4);
  await page.keyboard.press('k');
  await isAt(page, 'No track is new');
  await expect(bar(page)).toContainText('twoElectronic · Steady');
  await hears(page, 0, 0.05); // from its start

  await page.keyboard.press('z');
  await page.keyboard.press('z');
  await plays(page, 'one');
  await hears(page, 0, 0.5);
  await link(page, 'Listen');
  await expect(onListen(page)).toHaveText('two');
  await expect(page.getByRole('button', { name: 'Everything 2 tracks' })).toBeVisible();
});

for (const when of ['during', 'after']) {
  test(`music whose not for me is refused ${when} the audition goes on after it`, async ({
    page,
  }) => {
    await openAt(page, '/listen', { music: [MUSIC], judge: [ONE, TWO] });
    const { free, letGo } = gate();
    await page.route('/api/tracks/*/not-for-me', async (route) => {
      await free;
      await route.fulfill({ status: 500 });
    });
    await control(page).click();
    await page.getByRole('button', { name: 'Any, Calm, 1 track' }).click(); // the others are steady
    await press(page, 'Play');
    await hears(page, 0.5, 0);
    await press(page, 'Not for me');
    await press(page, 'Remove?');
    await expect.poll(stateOf(page)).toBe('suspended');
    await toAudition(page);
    await page.keyboard.press('Space');
    await hears(page, 0, 0.5);
    if (when === 'during') {
      letGo();
      await expect(notice(page)).toHaveText('music was not saved.');
      await plays(page, 'one'); // it goes on
    }
    await link(page, 'Listen');
    if (when === 'after') {
      await expect.poll(stateOf(page)).toBe('suspended');
      letGo();
    }
    await expect(onListen(page)).toHaveText('music');
    await hears(page, 0.5, 0);
  });
}

for (const [how, isHeard] of [
  ['left', false],
  ['ended by a verdict', true],
] as const) {
  test(`refused while the audition is paused, the music ${isHeard ? 'goes on' : 'is silent'} when that is ${how}`, async ({
    page,
  }) => {
    const { decoded } = await countDecoded(page);
    await openAt(page, '/listen', { music: [MUSIC], judge: [ONE], selection: { mood: 'Calm' } });
    const { free, letGo } = gate();
    await page.route('/api/tracks/*/not-for-me', async (route) => {
      await free;
      await route.fulfill({ status: 500 });
    });
    await press(page, 'Play');
    await hears(page, 0.5, 0);
    await press(page, 'Not for me');
    await press(page, 'Remove?');
    await expect.poll(stateOf(page)).toBe('suspended');
    await toAudition(page);
    await page.keyboard.press('Space');
    await hears(page, 0, 0.5);
    await page.keyboard.press('Space');
    await expect.poll(stateOf(page)).toBe('suspended');
    letGo();
    await expect(notice(page)).toHaveText('music was not saved.');
    if (isHeard) {
      await page.keyboard.press('k');
      await hears(page, 0.5, 0);
    } else {
      await leaveForMusic(page, decoded);
      await isPaused(page);
    }
  });
}

test('a track that is liked in the audition is among the favourites that play after it', async ({
  page,
}) => {
  const music = [{ ...MUSIC, liked: true }];
  await openAt(page, '/listen', { music, selection: { favourites: true } });
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await toAudition(page);
  await page.keyboard.press('l');
  await hears(page, 0, 0.4);
  await link(page, 'Listen');
  await expect(page.getByRole('button', { name: 'Favourites 2 tracks' })).toBeVisible();
  await hears(page, 0.5, 0);
  await expect(page.getByRole('button', { name: 'Previous' })).toBeDisabled();
  await press(page, 'Next');
  await expect(onListen(page)).toHaveText('one');
});

test('what the bar says of the track does not disturb it, also when it leaves the library', async ({
  page,
}) => {
  await openAt(page, '/make/audition');
  await page.keyboard.press('Space');
  await hears(page, 0, 0.5);
  await bar(page).getByRole('button', { name: 'Like' }).click();
  await expect(bar(page).getByRole('button', { name: 'Like' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const from = (await blocksOf(page)).length;
  await bar(page).getByRole('button', { name: 'Not for me' }).click();
  await bar(page).getByRole('button', { name: 'Remove?' }).click();
  await comesTo(page, (await timeOf(page)) + 1);
  await plays(page, 'one');
  const after = (await blocksOf(page)).slice(from);
  expect(Math.min(...after.map(({ right }) => right))).toBeGreaterThan(0.49);

  // The library is read again, without the ones that are not for me: their cards can be played all the same.
  await page.keyboard.press('x');
  await plays(page, 'two');
  await card(page, 'one').click();
  await plays(page, 'one');
  await hears(page, 0, 0.5);
});

test('when the browser stops the sound, the audition stands paused', async ({ page }) => {
  await openAt(page, '/listen');
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await toAudition(page);
  await page.keyboard.press('Space');
  await hears(page, 0, 0.5);
  await fromOutside(page, 'suspend');
  await expect(panel(page).getByRole('button', { name: 'Play' })).toBeVisible();
  await expect(page.getByText('playing', { exact: true })).toHaveCount(0);
  await page.keyboard.press('Space');
  await hears(page, 0, 0.5);
  await link(page, 'Listen');
  await hears(page, 0.5, 0);
});

test('of all tracks that were decoded, no more than two stay in memory', async ({ page }) => {
  const { inMemory } = await countDecoded(page);
  await openAt(page, '/listen');
  await press(page, 'Play');
  await expect.poll(inMemory).toBe(2);
  await toAudition(page);
  await page.keyboard.press('Space');
  await hears(page, 0, 0.5);
  await expect.poll(inMemory).toBe(2);
  await page.keyboard.press('k');
  await hears(page, 0, 0.4);
  const pressed = await clockOf(page);
  await scrub(page).fill('80');
  await goesOn(page, 80, pressed);
  await expect.poll(inMemory).toBe(2);
  await page.keyboard.press('Space');
  await expect.poll(stateOf(page)).toBe('suspended');
  await scrub(page).fill('60');
  await expect.poll(inMemory).toBe(2);
  await link(page, 'Listen');
  await expect(onListen(page)).toHaveText('music');
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await expect.poll(inMemory).toBe(2);
});

test('a row of Library plays its track also while the music is held back, and from its start', async ({
  page,
}) => {
  await openAt(page, '/listen');
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await toAudition(page);
  await page.keyboard.press('Space');
  await hears(page, 0, 0.5);
  await page.keyboard.press('Space');
  await expect.poll(stateOf(page)).toBe('suspended');

  // Paused in the audition, so the music waits.
  await link(page, 'Library');
  await expect(bar(page)).toContainText('musicElectronic · Calm');
  await press(page, 'Play other');
  await hears(page, 0.4, 0);
  await expect(bar(page)).toContainText('otherElectronic · Calm');

  // A track of the audition is one of the music here: it begins at its beginning.
  await press(page, 'Play one');
  await hears(page, 0, 0.05);
  await expect(bar(page)).toContainText('oneElectronic · Steady');
  await press(page, 'Previous');
  await hears(page, 0.4, 0);
  await press(page, 'Previous');
  await hears(page, 0.5, 0);
  await wasClean(page);
});

const BROKEN = 'The music folder /music is not there. Connect its disk, or put the folder back.';
for (const [what, fail, words] of [
  ['the server is away', (route) => route.abort(), 'Syntone does not answer.'],
  [
    'its library is broken',
    (route) => route.fulfill({ status: 503, json: { detail: BROKEN } }),
    BROKEN,
  ],
] satisfies [string, (route: Route) => Promise<void>, string][]) {
  test(`while ${what} it is not said of a track that it cannot be played`, async ({ page }) => {
    await openAt(page, '/make/audition');
    await page.route('/api/**', fail);
    await expect(page.getByText('GPU unknown')).toBeVisible();
    await page.keyboard.press('Space');
    await expect(said(page)).toHaveText(words);
    await expect(notice(page)).toBeEmpty();

    await page.unroute('/api/**');
    await expect(said(page)).toHaveCount(0);
    await page.keyboard.press('Space');
    await plays(page, 'one');
  });
}

test('Undo of a track that was deleted since says so, and the music goes on', async ({ page }) => {
  await openAt(page, '/listen', { judge: [ONE] });
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await toAudition(page);
  await page.keyboard.press('x');
  await expect(panel(page)).toContainText('No track is new');

  await link(page, 'Library');
  await press(page, 'Not for me 1');
  await press(page, 'Delete file one');
  await press(page, 'Delete file? one');
  await expect(page.getByRole('table', { name: 'Not for me' })).toHaveCount(0);
  await page.route(/\/api\/tracks\/one\//, (route) =>
    route.fulfill({ status: 404, json: { detail: 'Not Found' } }),
  );
  await page.route(/\/api\/audition/, (route) =>
    route.fulfill({ json: { tracks: [], session: null } }),
  );

  await toAudition(page);
  await page.keyboard.press('z');
  await expect(said(page)).toHaveText('one was deleted.');
  await expect(panel(page)).toContainText('No track is new');
  await expect(card(page, 'one')).toHaveCount(0);
  await expect(panel(page).getByRole('button', { name: /^Undo/ })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await expect(bar(page)).toContainText('musicElectronic · Calm');
  await hears(page, 0.5, 0);
});
