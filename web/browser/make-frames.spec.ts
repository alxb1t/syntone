import { expect, type Locator, type Page } from '@playwright/test';

import { test } from './app';
import { useTestFonts } from './fonts';
import { differences, openFrame, type Place } from './frames';
import { answerMake, chooseAsDrawn } from './makeServer';

test.use({ viewport: { width: 1360, height: 1180 } }); // frames 09 and 10

const FOOT = 1108; // where the frames have the player bar: iteration 2 makes it, and compares it
const TOP_BAR = { name: 'the top bar', x: 0, y: 0, width: 1360, height: 57 };

/** Leaves out what the frames do not draw: `hidden` leaves its place empty, so nothing else may have moved for it. */
const leaveOut = (part: Locator, how: 'hidden' | 'gone') =>
  part.evaluateAll((all: HTMLElement[], how) => {
    for (const { style } of all) {
      if (how === 'gone') style.display = 'none';
      else style.visibility = 'hidden';
    }
  }, how);

async function placeOf(name: string, part: Locator): Promise<Place> {
  const box = await part.boundingBox();
  if (!box) throw new Error(`${name} is not on the page`);
  return { name, ...box };
}

/** Frame 09 or 10, where nothing but the spec has the last word. */
async function openMakeFrame(page: Page, name: string) {
  await openFrame(page, name);
  // Where spec.md, sections 3 and 4, overrules the frames: the text of every button has weight 600, and one that is
  // disabled has 40 % opacity, also the step below the lowest count.
  await page.addStyleTag({
    content: `
      [role=dialog] a { font-weight: 600 !important }
      button[disabled] { opacity: 0.4 !important }
    `,
  });
  const lowest = page.locator('.step', { has: page.getByText('1', { exact: true }) });
  await lowest
    .getByRole('button', { name: 'One fewer', includeHidden: true })
    .evaluateAll((all) => {
      for (const one of all) one.style.opacity = '0.4';
    });
}

/** Make, with the batch of the frames, and with nothing that has the mouse or the focus. */
async function openMake(page: Page) {
  await answerMake(page);
  await page.goto('/make');
  await useTestFonts(page);
  await chooseAsDrawn(page);
  await page.mouse.move(0, 0);
  await page.evaluate(() => {
    (document.activeElement as HTMLElement).blur();
  });
  // By the operator, after the design: plan 03, D5.
  await leaveOut(page.getByRole('button', { name: /^Remove / }), 'hidden');
}

test('Choosing looks as frame 09 draws it, to the pixel', async ({ page }, info) => {
  await openMakeFrame(page, '09-web-make-choosing.html');
  const cards = await page.locator('.card').all();
  const names = ['Lantern hours', 'Glass grid', 'Study in D', 'Night freight', 'New prompt'];
  const places = [TOP_BAR];
  for (const [index, name] of [...names, 'This batch'].entries()) {
    const card = cards[index];
    if (card) places.push(await placeOf(name, card));
  }
  expect(places).toHaveLength(7);
  places.push({ name: 'all of it', x: 0, y: 57, width: 1360, height: FOOT - 57 });
  const drawn = await page.screenshot({ path: info.outputPath('drawn.png') });

  await openMake(page);
  const built = await page.screenshot({ path: info.outputPath('built.png') });

  expect(await differences(page, drawn, built, places)).toEqual([]);
});

test('the confirmation looks as frame 10 draws it, to the pixel', async ({ page }, info) => {
  await openMakeFrame(page, '10-web-make-confirmation.html');
  const places = [
    TOP_BAR,
    await placeOf('the dialog', page.getByRole('dialog')),
    { name: 'all of it', x: 0, y: 57, width: 1360, height: FOOT - 57 },
  ];
  const drawn = await page.screenshot({ path: info.outputPath('drawn.png') });

  await openMake(page);
  await page.getByRole('button', { name: 'Review and rent' }).click();
  await page.mouse.move(0, 0);
  // By the operator, after the design: plan 03, D3.
  await leaveOut(page.locator('dt', { hasText: 'Highest price' }), 'gone');
  await leaveOut(page.locator('dd', { has: page.getByLabel('Highest price') }), 'gone');
  const built = await page.screenshot({ path: info.outputPath('built.png') });

  expect(await differences(page, drawn, built, places)).toEqual([]);
});
