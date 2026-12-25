import { expect, type Page } from '@playwright/test';

import { track as newTrack } from '../src/audition/fakeTracks';
import type { Selection } from '../src/player/selection';
import { test } from './app';
import { answerAudition, card, panel } from './audition';
import { countDecoded } from './decoded';
import {
  audioOf,
  bar,
  blocksOf,
  CLICK,
  comesTo,
  fromOutside,
  gate,
  give,
  hears,
  hold,
  largestStep,
  LEFT,
  levelOf,
  longestSilence,
  noChance,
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
const short = (name: string, level: number): Tone => ({ name, level: [0, level], length: 2.5 });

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

const scrub = (page: Page) => page.getByRole('slider', { name: /^Position in/ });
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
const timeOf = async (page: Page) => (await blocksOf(page)).at(-1)?.time ?? NaN;
/** Nothing clicked. */
async function wasClean(page: Page) {
  expect(largestStep(await blocksOf(page))).toBeLessThan(CLICK);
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

  await page.keyboard.press('Space');
  await plays(page, 'one');
  await hears(page, 0, 0.5);
  await expect(scrub(page)).toHaveValue(/4[678]/);
  await expect(bar(page)).toContainText('oneAudition · Electronic · Steady');

  await page.keyboard.press('k');
  await plays(page, 'two');
  await hears(page, 0, 0.4);
  await page.keyboard.press('ArrowRight');
  await plays(page, 'three');
  await hears(page, 0, 0.3);
  await expect(scrub(page)).toHaveValue(/4[56]/);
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
  await panel(page).getByRole('button', { name: 'Play' }).click();
  await hears(page, 0, 0.5);
  await page.keyboard.press('Space');
  await expect.poll(stateOf(page)).toBe('suspended');
  await expect(page.getByText('playing', { exact: true })).toHaveCount(0);
  const place = Number(await scrub(page).inputValue());
  await page.keyboard.press('Space');
  await plays(page, 'one');
  await hears(page, 0, 0.5);
  expect(Number(await scrub(page).inputValue())).toBeLessThan(place + 2);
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
  await openAt(page, '/listen', { music: [{ ...OTHER }, music] });
  await press(page, 'Play');
  await press(page, 'Next');
  await expect(onListen(page)).toHaveText('music');
  await hears(page, 0.5, 0);
  await toAudition(page);
  const before = await timeOf(page);
  await page.keyboard.press('n');
  await hears(page, 0, 0.4);
  await comesTo(page, before + 6); // longer than it takes to that place

  await link(page, 'Listen');
  await expect(onListen(page)).toHaveText('music');
  await hears(page, 0.5, 0);
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await hears(page, 0.2, 0);
  await expect(page.getByRole('button', { name: 'Previous' })).toBeEnabled();

  const blocks = await blocksOf(page);
  expect(largestStep(blocks.filter(({ time }) => time < before + 6))).toBeLessThan(CLICK);
  const start = blocks.find(({ left }) => left > 0.42)?.time ?? NaN;
  const back = blocks.find(({ time, left }) => time > before + 5 && left > 0.42)?.time ?? NaN;
  const there = blocks.find(({ time, left }) => time > back + 0.1 && left < 0.21)?.time ?? NaN;
  const heard = before - start + (there - back);
  expect(heard).toBeGreaterThan(3.7); // it has faded in since, and played on until the other was there
  expect(heard).toBeLessThan(5.1);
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
  const paused = (await blocksOf(page)).length;
  await toAudition(page);
  await page.keyboard.press('Space');
  await hears(page, 0, 0.5);
  await link(page, 'Listen');
  await expect(onListen(page)).toHaveText('music');
  await expect(page.getByText('paused')).toBeVisible();
  await expect.poll(stateOf(page)).toBe('suspended');
  const later = (await blocksOf(page)).slice(paused + 8);
  expect(Math.max(...later.map(({ left }) => left))).toBe(0);

  const from = await timeOf(page);
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await comesTo(page, from + 0.5);
  const blocks = (await blocksOf(page)).filter(({ time }) => time > from + 0.2);
  // It was past its first second, which is softer.
  expect(
    Math.min(...blocks.filter(({ left }) => left > 0).map(({ left }) => left)),
  ).toBeGreaterThan(0.4);
  expect(largestStep(blocks)).toBeLessThan(CLICK);
});

test('an audition that was paused when it is left leaves the music paused, at its place', async ({
  page,
}) => {
  const music = { ...MUSIC, level: [0.2, 0] as [number, number] };
  music.later = { from: 1, level: [0.5, 0] };
  await openAt(page, '/listen', { music: [music] });
  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await toAudition(page);
  await page.keyboard.press('Space');
  await hears(page, 0, 0.5);
  await page.keyboard.press('Space');
  await expect.poll(stateOf(page)).toBe('suspended');
  const paused = await timeOf(page);

  await link(page, 'Listen');
  await expect(onListen(page)).toHaveText('music');
  await expect(page.getByText('paused')).toBeVisible();
  await page.waitForTimeout(300); // longer than it takes to go on
  await expect.poll(stateOf(page)).toBe('suspended');
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();

  await press(page, 'Play');
  await hears(page, 0.5, 0);
  await comesTo(page, paused + 0.5);
  const after = (await blocksOf(page)).filter(({ time }) => time > paused + 0.2);
  // It was past its first second, which is softer.
  expect(Math.min(...after.map(({ left }) => left).filter((left) => left > 0))).toBeGreaterThan(
    0.4,
  );
  expect(largestStep(after)).toBeLessThan(CLICK);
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
  await expect(page.getByRole('alert')).toHaveText('one cannot be played.');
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
  await expect(page.getByRole('alert')).toHaveText('one cannot be played.');

  await link(page, 'Listen');
  await expect(onListen(page)).toHaveText('music');
  await page.waitForTimeout(300); // longer than it takes to go on
  await expect(page.getByText('paused')).toBeVisible();
  await expect.poll(stateOf(page)).toBe('suspended');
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
  await expect(page.getByRole('alert')).toContainText('The verdict on one was not saved.');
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
  const one = { ...ONE, later: { from: 60, level: [0, 0.5] as [number, number] } };
  await openAt(page, '/make/audition', { judge: [one] });
  await page.keyboard.press('Space');
  await hears(page, 0, 0.05);
  await expect.poll(async () => (await places()).length).toBe(2); // it comes again after itself

  const box = await scrub(page).boundingBox();
  if (!box) throw new Error('there is no bar');
  const at = (share: number) => [box.x + box.width * share, box.y + box.height / 2] as const;
  await page.mouse.move(...at(0.46));
  await page.mouse.down();
  for (let share = 0.46; share < 0.8; share += 0.01) await page.mouse.move(...at(share));
  await expect(panel(page)).toContainText(/1:(19|20|18)1:40/);
  await page.mouse.up();
  await hears(page, 0, 0.5);
  await expect.poll(async () => (await places()).length).toBe(4);
  expect((await places())[2]).toBeGreaterThan(76);
  await expect(scrub(page)).toHaveValue(/(79|8[0-3])/);
  await plays(page, 'one');

  // Its arrows are its own, and Space is not.
  await scrub(page).focus();
  const before = Number(await scrub(page).inputValue());
  for (let time = 0; time < 5; time++) await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await places()).length).toBe(6);
  expect(Math.abs((await places())[4] ?? NaN) - before).toBeLessThan(0);
  await page.keyboard.press('Space');
  await expect.poll(stateOf(page)).toBe('suspended');

  // Sought in the pause it stays paused, at the new place.
  await scrub(page).fill('10');
  await expect(panel(page)).toContainText('0:101:40');
  await page.waitForTimeout(300); // the thumb has rested
  await expect(panel(page).getByRole('button', { name: 'Play' })).toBeVisible();
  await expect.poll(stateOf(page)).toBe('suspended');
  const paused = await timeOf(page);
  await page.keyboard.press('Space');
  await hears(page, 0, 0.05);
  await expect(scrub(page)).toHaveValue(/1[0-3]/);
  const after = (await blocksOf(page)).filter(({ time }) => time > paused + 0.1);
  expect(Math.max(...after.map(({ right }) => right))).toBeLessThan(0.06);
  await wasClean(page);
});

test('sought at its end, a track goes on into the next new one', async ({ page }) => {
  await openAt(page, '/make/audition');
  await page.keyboard.press('Space');
  await hears(page, 0, 0.5);
  await scrub(page).fill('100');
  await plays(page, 'two');
  await hears(page, 0, 0.4);
  await expect(scrub(page)).toHaveValue(/4[5-8]/);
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

  await card(page, 'two').click();
  await expect(page.getByRole('alert')).toHaveText('two cannot be played.');
  await isAt(page, 'two');
  await expect(page.getByText('playing', { exact: true })).toHaveCount(0);
  await expect(bar(page)).toContainText('twoAudition');
  await expect(bar(page).getByRole('button', { name: 'Play' })).toBeVisible();
  await expect.poll(stateOf(page)).toBe('suspended');

  await page.keyboard.press('Space');
  await expect(page.getByRole('alert')).toHaveText('two cannot be played.');
  isThere = true;
  await page.keyboard.press('Space');
  await plays(page, 'two');
  await hears(page, 0, 0.4);
  await expect(page.getByRole('alert')).toHaveCount(0);

  isThere = false;
  await page.keyboard.press('n');
  await hears(page, 0, 0.3);
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.keyboard.press('x');
  await expect(page.getByRole('alert')).toHaveCount(0);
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
  await scrub(page).fill('80');
  await expect(scrub(page)).toHaveValue('81');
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
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('one was deleted.');
  await expect(panel(page)).toContainText('No track is new');
  await expect(card(page, 'one')).toHaveCount(0);
  await expect(panel(page).getByRole('button', { name: /^Undo/ })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await expect(bar(page)).toContainText('musicElectronic · Calm');
  await hears(page, 0.5, 0);
});
