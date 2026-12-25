import { expect, type Locator, type Page } from '@playwright/test';

import { test } from './app';
import { useTestFonts } from './fonts';
import { differences, openFrame, type Place } from './frames';
import { answerMake, chooseAsDrawn } from './makeServer';
import { give, LEFT } from './music';
import { FAILED, NO_STOCK, RUNNING } from './sessions';

test.use({ viewport: { width: 1360, height: 1180 } }); // frames 09 and 10, and high enough for the others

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

for (const { name, frame, news, foot } of [
  { name: 'the session that runs', frame: '11-web-make-session-running', news: RUNNING, foot: 828 },
  { name: 'No stock', frame: '12-web-make-no-stock', news: NO_STOCK, foot: 828 },
  { name: 'Failed', frame: '13-web-make-failed', news: FAILED, foot: 908 },
]) {
  test(`${name} looks as frame ${frame.slice(0, 2)} draws it, to the pixel`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 1360, height: foot + 72 });
    await openFrame(page, `${frame}.html`);
    // Where spec.md, section 3, overrules the frames, a state headline is a `title`; and where frame 16, which has the
    // parts, does: the dot of the pill and the primary button have no edge.
    await page.addStyleTag({
      content: `
        .card h2 { letter-spacing: -0.01em }
        :is([role=status] > span, .btn)[style*="background: var(--accent)"] { border: 0 !important }
      `,
    });
    // Until iteration 6 there is no audition: plan 03, D13.
    await page.getByRole('link', { name: 'Audition 3 tracks' }).evaluateAll((all) => {
      for (const one of all) one.textContent = 'Open Listen';
    });
    const places = [TOP_BAR];
    for (const [index, card] of (await page.locator('.card').all()).entries()) {
      places.push(await placeOf(index ? 'the notice' : 'the steps', card));
    }
    places.push(
      await placeOf('the tracks', page.getByRole('region', { name: 'Tracks' })),
      // The player bar below it is made and compared by iteration 2.
      { name: 'all of it', x: 0, y: 57, width: 1360, height: foot - 57 },
    );
    const drawn = await page.screenshot({ path: info.outputPath('drawn.png') });

    const landed = news.session?.tracks.flatMap(({ name }) => name ?? []) ?? [];
    await give(
      page,
      ['Another', ...landed].map((name) => ({ ...LEFT, name })),
    );
    await answerMake(page, { news });
    await page.goto('/make');
    const rows = page.getByRole('list', { name: 'Tracks' });
    await expect(rows).toBeVisible();
    await expect(rows.getByRole('button')).toHaveCount(landed.length);
    await useTestFonts(page);
    const built = await page.screenshot({ path: info.outputPath('built.png') });

    expect(await differences(page, drawn, built, places)).toEqual([]);
  });
}
