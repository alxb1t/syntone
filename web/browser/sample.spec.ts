import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { expect, type Locator, type Page } from '@playwright/test';

import { test } from './app';
import { useTestFonts } from './fonts';

const DESIGN = join(import.meta.dirname, '../../docs/design/html');
const STATES = ['rest', 'hover', 'pressed', 'focused', 'disabled', 'on'];

test.use({ viewport: { width: 1360, height: 1100 } }); // frame 16

/** A frame of the design, in the fonts of the tests. Its own come from the network, so they are not fetched. */
async function openFrame(page: Page, name: string) {
  await page.route(/^https:/, (route) => route.abort());
  await page.goto(pathToFileURL(join(DESIGN, name)).href);
  await useTestFonts(page);
  // Where spec.md, section 3, overrules the frame: all numbers use tabular figures, and the count in
  // the selection control is a label, of weight 500, as frame 07 has it.
  await page.addStyleTag({
    content: `
      * { font-variant-numeric: tabular-nums !important }
      .g button > span:nth-child(2) { font-weight: 500 !important }
    `,
  });
}

/** The places of frame 16 to look at: each part in each state, the pills, and the small ones below. */
async function placesOfTheFrame(page: Page) {
  const places: { name: string; x: number; y: number; width: number; height: number }[] = [];
  const add = async (name: string, part: Locator) => {
    const box = await part.boundingBox();
    if (!box) throw new Error(`${name} is not on the page`);
    places.push({ name, ...box });
  };
  await add('the heads of the columns', page.locator('body > div > div').first());
  for (const row of await page.locator('.g').all()) {
    const name = (await row.locator('.nm').innerText()).split('\n')[0] ?? '';
    await add(`${name}, its name`, row.locator('.nm'));
    for (const [column, cell] of (await row.locator(':scope > div').all()).entries()) {
      await add(`${name}, ${STATES[column] ?? ''}`, cell);
    }
  }
  for (const part of await page.locator('body > div > div:last-child > div > div').all()) {
    await add((await part.innerText()).replaceAll('\n', ' '), part);
  }
  return places;
}

test('each part looks in each state as frame 16 draws it, to the pixel', async ({ page }) => {
  await openFrame(page, '16-system-components.html');
  const places = await placesOfTheFrame(page);
  expect(places).toHaveLength(1 + 11 * 7 + 4 + 5);
  const drawn = (await page.screenshot()).toString('base64');

  await openSample(page);
  const built = (await page.screenshot()).toString('base64');

  const different = await page.evaluate(
    async ({ drawn, built, places }) => {
      const pixels = async (png: string) => {
        const image = new Image();
        image.src = `data:image/png;base64,${png}`;
        await image.decode();
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('no canvas');
        context.drawImage(image, 0, 0);
        return ({ x, y, width, height }: (typeof places)[number]) =>
          context.getImageData(x, y, width, height).data;
      };
      const [frame, sample] = await Promise.all([pixels(drawn), pixels(built)]);
      return places.flatMap((place) => {
        const [a, b] = [frame(place), sample(place)];
        const count = a.filter((value, index) => Math.abs(value - (b[index] ?? 0)) > 2).length;
        return count ? [`${place.name}: ${String(count)}`] : [];
      });
    },
    { drawn, built, places },
  );
  expect(different).toEqual([]);
});

/** The sample page. Gives the first control in each column of each row, by the row's name. */
async function openSample(page: Page) {
  await page.goto('/sample');
  await expect(page.getByRole('main')).toBeVisible();
  await useTestFonts(page);
  return (name: string, state: string) =>
    page
      .getByRole('region', { name, exact: true })
      .locator(':scope > div')
      .nth(STATES.indexOf(state))
      .locator('button, input')
      .first();
}

/** All that the browser computed for how it looks. */
const look = (part: Locator) =>
  part.evaluate((element) =>
    Object.fromEntries(
      [...getComputedStyle(element)].map((name) => [
        name,
        getComputedStyle(element).getPropertyValue(name),
      ]),
    ),
  );

const PRESSED = [
  'Chip, filter',
  'Pulse step',
  'Like',
  'Not for me',
  'Play / pause',
  'Previous, next',
  'Selection control',
  'Button, primary',
  'Button, secondary',
  'Button, small word',
];

test('under a real mouse each part looks as the sample shows it', async ({ page }) => {
  const part = await openSample(page);
  for (const name of [...PRESSED, 'Field']) {
    const rest = part(name, 'rest');
    await rest.hover();
    expect(await look(rest), `${name}, hover`).toEqual(await look(part(name, 'hover')));
    if (name === 'Field') continue; // a press puts the cursor in it
    await page.mouse.down();
    expect(await look(rest), `${name}, pressed`).toEqual(await look(part(name, 'pressed')));
    // Let go elsewhere, so that nothing is pressed.
    await page.mouse.move(0, 0);
    await page.mouse.up();
  }
});

test('focused by keyboard each part looks as the sample shows it', async ({ page }) => {
  const part = await openSample(page);
  await page.keyboard.press('Tab');
  for (const name of [...PRESSED, 'Field']) {
    const rest = part(name, 'rest');
    await rest.focus();
    expect(await look(rest), name).toEqual(await look(part(name, 'focused')));
  }
});

test('a click leaves no focus ring, the next Tab shows one', async ({ page }) => {
  const part = await openSample(page);
  await part('Like', 'rest').click();
  await expect(part('Like', 'rest')).toBeFocused();
  await expect(part('Like', 'rest')).toHaveCSS('outline-style', 'none');

  await page.keyboard.press('Tab');
  await expect(part('Like', 'hover')).toBeFocused();
  await expect(part('Like', 'hover')).toHaveCSS('outline', '2px solid rgb(240, 167, 60)');
});

test('not for me keeps the focus through both presses', async ({ page }) => {
  await openSample(page);
  const button = page.getByRole('button', { name: 'Not for me' }).nth(5);
  const armed = page.getByRole('button', { name: 'Remove?' }).nth(1);
  await expect(button).toHaveCSS('width', '44px');

  await button.press('Enter');
  await expect(armed).toBeFocused();
  await expect(armed).toHaveCSS('height', '44px');
  await expect(armed).toHaveCSS('color', 'rgb(240, 138, 122)');
  await armed.press('Enter');
  await expect(armed).toBeHidden();
  await expect(button).toBeFocused();
});

test('count fades the step that has come to its end', async ({ page }) => {
  await openSample(page);
  const more = page.getByRole('button', { name: 'One more' });
  await expect(more).toHaveCSS('opacity', '1');
  await more.press('Enter');
  await more.press('Enter');
  await expect(more).toHaveCSS('opacity', '0.4');
  await expect(more).toBeFocused();
});

test('the parts have the sizes of their places', async ({ page }) => {
  await openSample(page);
  const sizes = async (name: string) =>
    page.getByRole('button', { name, exact: true }).evaluateAll((all) => [
      ...new Set(
        all.map((one) => {
          const style = getComputedStyle(one);
          return `${style.width} ${style.height} ${style.borderTopWidth}`;
        }),
      ),
    ]);
  expect(await sizes('Pause')).toEqual(['72px 72px 1px', '48px 48px 1px', '44px 44px 1px']);
  expect(await sizes('Next')).toEqual(['48px 48px 0px', '40px 40px 0px']);
  const verdict = ['44px 44px 1px', '40px 40px 0px', '32px 32px 0px'];
  expect(await sizes('Like')).toEqual(verdict);
  expect(await sizes('Not for me')).toEqual(verdict);
});

test('on the drawn background a control has the edge and the fill of glass', async ({ page }) => {
  await openSample(page);
  const glass = page.locator('[data-surface="glass"]');
  const parts = [
    glass.getByRole('button', { name: 'Cinematic · Calm' }),
    glass.getByText('Cinematic', { exact: true }),
    glass.getByRole('group', { name: 'Pulse' }),
    glass.getByRole('button', { name: 'Like' }),
    glass.getByRole('button', { name: 'Not for me' }),
  ];
  for (const part of parts) {
    await expect(part).toHaveCSS('border', '1px solid rgba(242, 236, 228, 0.16)');
    await expect(part).toHaveCSS('background-color', 'rgba(20, 17, 15, 0.5)');
    await expect(part).toHaveCSS('backdrop-filter', 'blur(20px)');
  }
});

test('the fifth state of the session pill is in the colour of danger', async ({ page }) => {
  await openSample(page);
  const pill = page.getByRole('link', { name: 'Release not confirmed' });
  await expect(pill).toHaveCSS('border', '1px solid rgb(240, 138, 122)');
  await expect(pill).toHaveCSS('color', 'rgb(240, 138, 122)');
});
