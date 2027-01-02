import { expect, type Page } from '@playwright/test';

import { test } from './app';
import { useTestFonts } from './fonts';
import { differences, leaveOut, leaveOutPlace, openFrame, placeOf } from './frames';
import { give, LEFT, noChance, press, type Tone } from './music';

/** A day of this year, so that it is written without one. */
const on = (day: string) => `${String(new Date().getFullYear())}-${day}T12:00:00Z`;

const track = (
  name: string,
  kind: `${string} · ${string}`,
  tempo: number,
  length: `${string}:${string}`,
  day: string,
  liked = false,
): Tone => {
  const [category, mood] = kind.split(' · ');
  const [minutes, seconds] = length.split(':').map(Number);
  const made_at = on(day);
  const seen = { name, category, mood, tempo, made_at, liked };
  return { level: LEFT.level, length: (minutes ?? 0) * 60 + (seconds ?? 0), ...seen };
};

const DRAWN = [
  track('Slow Lantern', 'Cinematic · Calm', 72, '5:04', '12-18', true),
  track('Glass Harbor', 'Electronic · Steady', 96, '4:58', '12-18'),
  track('Paper Moons', 'Classical · Calm', 60, '5:12', '12-18', true),
  track('Northern Relay', 'Electronic · Driving', 124, '5:01', '12-09'),
  track('Low Tide Engine', 'Cinematic · Steady', 88, '5:20', '12-09', true),
  track('Quiet Arithmetic', 'Classical · Steady', 76, '4:47', '12-09'),
  track('Ember Field', 'Cinematic · Driving', 110, '5:09', '11-27'),
  track('Soft Circuit', 'Electronic · Calm', 80, '5:00', '11-27', true),
  track('Long Corridor', 'Cinematic · Calm', 66, '5:16', '11-14'),
  track('Second Light', 'Classical · Calm', 58, '5:03', '11-14'),
];
const REMOVED = [
  { ...track('Tin Parade', 'Electronic · Driving', 120, '5:00', '11-01'), removed_at: on('12-09') },
  { ...track('Hollow Bells', 'Classical · Steady', 70, '5:00', '11-01'), removed_at: on('11-27') },
  { ...track('Static Bloom', 'Electronic · Steady', 90, '5:00', '11-01'), removed_at: on('11-14') },
];
/** The frame counts more than it draws. */
const more = (count: number, like: Tone) =>
  Array.from({ length: count }, (_, i) => ({ ...like, name: `not drawn ${String(i)}` }));

/** Library as the frame has it: one track plays, and another gets a new name. */
async function openLibrary(page: Page) {
  await noChance(page);
  await give(page, [
    ...DRAWN,
    ...more(25, track('', 'Electronic · Calm', 80, '5:00', '10-01')),
    ...REMOVED,
    ...more(3, { ...LEFT, removed_at: on('10-01') }),
  ]);
  await page.goto('/library');
  await useTestFonts(page);
  await press(page, 'Medium');
  await page.getByRole('slider', { name: 'Volume' }).fill('62');
  await press(page, 'Play Glass Harbor'); // so that there is a previous one
  await press(page, 'Play Slow Lantern');
  await press(page, 'Not for me 6');
  await press(page, 'Rename Low Tide Engine');
  await page.keyboard.press('ArrowRight'); // its name is no longer marked
  await leaveOut(page.getByRole('row').filter({ hasText: 'not drawn' }), 'gone');
  await page.mouse.move(0, 0);
}

test('Library looks as frame 08 draws it, to the pixel', async ({ page }, info) => {
  await openFrame(page, '08-web-library.html');
  // The table is sorted by this heading, after the design: plan 05, D1.
  await page.getByRole('columnheader', { name: 'Made' }).evaluate((heading) => {
    heading.style.color = 'var(--text-1)';
  });
  const places = [
    { name: 'the top bar', x: 0, y: 0, width: 1360, height: 57 },
    await placeOf('the tracks', page.getByRole('table').first()),
    await placeOf('those that are not for me', page.getByRole('table').last()),
    await placeOf('the player', page.getByRole('contentinfo')),
    { name: 'all of it', x: 0, y: 0, width: 1360, height: 1040 },
  ];
  const drawn = await page.screenshot({ path: info.outputPath('drawn.png') });

  await openLibrary(page);
  // By the operator, after the design: plan 05, D1 and D4. The menus of D3 look like the frame's text until they are used.
  await leaveOutPlace(page);
  await leaveOut(page.locator('[aria-sort] svg'), 'hidden');
  await leaveOut(page.getByRole('button', { name: /^Delete file / }), 'hidden');
  if (process.platform === 'darwin') {
    // There the frame's column of the names comes out 1/64 of a pixel wider than on Linux, and a Mac shows that in the
    // text of all the columns after it. The app has the width of Linux.
    await page.getByRole('table', { name: 'Tracks' }).evaluate((table) => {
      const columns = getComputedStyle(table).getPropertyValue('--columns');
      table.style.setProperty('--columns', columns.replace('26.844%', '26.845%'));
    });
  }
  const built = await page.screenshot({ path: info.outputPath('built.png') });

  expect(await differences(page, drawn, built, places)).toEqual([]);
});
