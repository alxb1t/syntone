import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, type Page } from '@playwright/test';

import { backdrop } from '../src/background/backdrop';
import { PROJECT, test } from './app';
import { catchFades, settle } from './motion';
import { control, give, noChance, playOffline, press, track } from './music';

/**
 * The colours of the background on a screen of Display P3, in a window as large as the Mac app's. The tests of the
 * Mac app hold its background to them. After a change of the rule `make background-colours` writes them anew.
 */
const FILE = join(PROJECT, 'docs/design/background/backdrop.colours.json');
const SIZE = { width: 400, height: 700 };

/** How many of the 255 steps a colour may be from the written one: each machine rounds the layers in its own way. */
const ROUNDING = 2;

interface Picture {
  /** Its `id`. Null when there is none, so that there are only the rings. */
  track: string | null;
  hue: number;
  state: 'playing' | 'paused' | 'picker';
  /** Of motion. */
  seconds: number;
  /** `[x, y, "rrggbb"]` of single pixels, one for each point. */
  spots: [number, number, string][];
}

const PICTURES: Omit<Picture, 'spots'>[] = [
  { track: 'Slow Lantern', hue: 285, state: 'playing', seconds: 0 },
  { track: 'Slow Lantern', hue: 285, state: 'playing', seconds: 100 },
  { track: 'Slow Lantern', hue: 285, state: 'paused', seconds: 0 },
  { track: 'Slow Lantern', hue: 285, state: 'picker', seconds: 0 },
  { track: 'Glass Harbor', hue: 200, state: 'playing', seconds: 0 },
  { track: 'Glass Harbor', hue: 200, state: 'playing', seconds: 1000 },
  { track: 'Glass Harbor', hue: 200, state: 'paused', seconds: 1000 },
  { track: 'Paper Moons', hue: 25, state: 'playing', seconds: 3600 },
  { track: 'Paper Moons', hue: 25, state: 'paused', seconds: 3600 },
  { track: null, hue: 0, state: 'playing', seconds: 0 },
];

// A graphics card made of software, the same on every machine. With none, as on GitHub, Chrome puts the layers together
// in sRGB, and the strongest colours of Display P3 are lost.
test.use({
  launchOptions: {
    args: [
      '--force-color-profile=display-p3-d65',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
    ],
  },
});

/** Not on a ring, which each program draws a little differently at its edges, but for the ones that stand alone. */
function spotsOf({ track, hue }: Omit<Picture, 'spots'>): { x: number; y: number }[] {
  const { rings, ringCentre } = backdrop(track ?? undefined, hue, SIZE.width);
  const [cx, cy] = [(ringCentre.x / 100) * SIZE.width, (ringCentre.y / 100) * SIZE.height];
  const isClear = (x: number, y: number) =>
    rings.every((diameter) => Math.abs(Math.hypot(x - cx, y - cy) - diameter / 2) > 4);
  const spots = [];
  for (let y = 10; y < SIZE.height; y += 52) {
    for (let x = 10; x < SIZE.width; x += 54) if (isClear(x, y)) spots.push({ x, y });
  }
  if (!track) spots.push(...rings.map((diameter) => ({ x: cx, y: cy + diameter / 2 - 1 })));
  return spots;
}

/** The web app's own drawing of it, over the whole window. */
async function draw(page: Page, { track: id, hue, state, seconds }: Omit<Picture, 'spots'>) {
  const category = { 285: 'Cinematic', 200: 'Electronic' }[hue] ?? 'Classical';
  await catchFades(page);
  await noChance(page);
  await playOffline(page, { sampleRate: 8000, seconds: 1 });
  await give(
    page,
    [{ name: id ?? 'any', category, level: [0, 0], length: 60 }],
    id ? {} : { category: 'Classical', mood: 'Driving' },
  );
  await page.setViewportSize({ width: 1360, height: 1040 }); // where all its buttons have their place
  await page.goto('/listen');
  if (id) {
    await expect(track(page)).toHaveText(id);
    if (state !== 'paused') await press(page, 'Play');
  }
  if (state === 'picker') await control(page).click();
  await page.setViewportSize(SIZE);
  await page.addStyleTag({
    content: `main > [aria-hidden]:has(> :last-child:empty) { position: fixed; z-index: 1000 }`,
  });
  await settle(page);
  await page.evaluate(async (time) => {
    const all = document.getAnimations();
    for (const animation of all) animation.currentTime = time;
    await Promise.allSettled(all.map(({ ready }) => ready));
    for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame);
  }, seconds * 1000);
}

/** In Display P3. */
async function coloursAt(page: Page, spots: { x: number; y: number }[]) {
  const shot = await page.screenshot();
  return page.evaluate(
    async ({ shot, spots }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${shot}`;
      await image.decode();
      const context = new OffscreenCanvas(image.width, image.height).getContext('2d', {
        colorSpace: 'display-p3',
      });
      if (!context) throw new Error('no canvas');
      context.drawImage(image, 0, 0);
      return spots.map(({ x, y }) => [...context.getImageData(x, y, 1, 1).data.slice(0, 3)]);
    },
    { shot: shot.toString('base64'), spots },
  );
}

const hex = (colour: number[]) => colour.map((v) => v.toString(16).padStart(2, '0')).join('');
const parts = (hex: string) => [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16));

test('the background has the colours that the Mac app is held to', async ({ page }) => {
  test.slow();
  const drawn: Picture[] = [];
  for (const picture of PICTURES) {
    const places = spotsOf(picture);
    await draw(page, picture);
    const colours = await coloursAt(page, places);
    const spots = places.map(({ x, y }, i): [number, number, string] => [
      x,
      y,
      hex(colours[i] ?? []),
    ]);
    drawn.push({ ...picture, spots });
  }
  if (process.env.BACKGROUND_COLOURS === 'write') {
    const lines = drawn.map((picture) => `  ${JSON.stringify(picture)}`);
    await writeFile(FILE, `[\n${lines.join(',\n')}\n]\n`);
  }
  const told = JSON.parse(await readFile(FILE, 'utf8')) as Picture[];
  expect(told.map(({ spots, ...picture }) => ({ ...picture, count: spots.length }))).toEqual(
    drawn.map(({ spots, ...picture }) => ({ ...picture, count: spots.length })),
  );
  const furthest = drawn.map(({ track, state, seconds, spots }, i) => ({
    picture: `${String(track)}, ${state}, ${String(seconds)} s`,
    steps: Math.max(
      ...spots.map(([x, y, colour], k) => {
        const [toldX, toldY, toldColour = ''] = told[i]?.spots[k] ?? [];
        if (x !== toldX || y !== toldY) return Infinity;
        const [one, other] = [parts(colour), parts(toldColour)];
        return Math.max(...one.map((v, j) => Math.abs(v - (other[j] ?? Infinity))));
      }),
    ),
  }));
  expect(furthest.filter(({ steps }) => steps > ROUNDING)).toEqual([]);
});
