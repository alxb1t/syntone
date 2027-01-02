import { expect, type Locator, type Page } from '@playwright/test';

import { track } from '../src/audition/fakeTracks';
import { test } from './app';
import { answerAudition, panel } from './audition';
import { coloursAt, differences, placeOf } from './frames';
import { answerMake } from './makeServer';
import { settle } from './motion';
import { control, gate, LEFT, open, RIGHT } from './music';
import { RUNNING } from './sessions';

/** WCAG's contrast of two colours, as 0 to 255. */
function contrast(one: number[] = [], other: number[] = []) {
  const light = (colour: number[]) =>
    [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
      const value = (colour[i] ?? NaN) / 255;
      return sum + weight * (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    }, 0);
  const [dark = NaN, bright = NaN] = [light(one), light(other)].toSorted((a, b) => a - b);
  return (bright + 0.05) / (dark + 0.05);
}

/** The contrast of two colours in the picture of the page, each so far left of the middle of this part's left edge. */
async function besideOf(page: Page, part: Locator, ...away: [one: number, other: number]) {
  const { x, y, height } = await placeOf('it', part);
  const [one, other] = await coloursAt(
    page,
    away.map((away) => ({ x: Math.round(x - away), y: Math.floor(y + height / 2) })),
  );
  return contrast(one, other);
}

/** Of the edge of this part, against what is left of the part. */
const edgeOf = (page: Page, part: Locator) => besideOf(page, part, 0, 2);
/** Of its focus ring, which is 2 wide, 2 away from it. */
const ringOf = (page: Page, part: Locator) => besideOf(page, part, 3, 7);

/** The strongest contrast inside this part, which is that of its text, against its upper left corner. */
async function textOf(page: Page, part: Locator) {
  const { x, y, width, height } = await placeOf('it', part);
  const spots = [{ x: Math.ceil(x) + 4, y: Math.ceil(y) + 4 }];
  for (let down = 4; down < height - 4; down++) {
    for (let along = 4; along < width - 4; along++) {
      spots.push({ x: Math.ceil(x) + along, y: Math.ceil(y) + down });
    }
  }
  const [ground, ...all] = await coloursAt(page, spots);
  return Math.max(...all.map((colour) => contrast(colour, ground)));
}

test.describe('with a wish for more contrast', () => {
  test.beforeEach(({ page }) => page.emulateMedia({ contrast: 'more' }));

  test('the edge of each control on the drawn background holds 3 to 1, and none is see-through', async ({
    page,
  }) => {
    await open(page, [LEFT, RIGHT]);
    await settle(page);
    // As bright as the rule of the background can get behind its scrim: spec.md, section 7.
    await page.addStyleTag({
      content: 'main > [aria-hidden] { visibility: hidden } main { background: rgb(67 67 67) }',
    });
    const button = (name: string) => page.getByRole('main').getByRole('button', { name });
    const parts = {
      selection: control(page),
      chip: page.getByRole('main').getByText('Electronic', { exact: true }),
      pulse: page.getByRole('group', { name: 'Pulse' }),
      like: button('Like'),
      'not for me': button('Not for me'),
      play: button('Play'),
    };
    for (const [name, part] of Object.entries(parts)) {
      expect(await edgeOf(page, part), name).toBeGreaterThan(3);
      if (name === 'play') continue;
      await expect(part).toHaveCSS('background-color', 'rgb(20, 17, 15)');
      await expect(part).toHaveCSS('backdrop-filter', 'none');
    }
  });

  test('the cells of the picker have an edge of 3 to 1, and the empty ones a text of 4.5 to 1', async ({
    page,
  }) => {
    await open(page, [LEFT, RIGHT]);
    await control(page).click();
    await page.mouse.move(0, 0);
    await settle(page);
    await expect(control(page)).toHaveCSS('border-color', 'rgb(161, 150, 139)'); // not on glass any more
    const cell = (name: string) => page.getByRole('dialog').getByRole('button', { name });
    expect(await edgeOf(page, cell('Electronic, Calm, 2 tracks'))).toBeGreaterThan(3);
    for (const name of ['Classical, Calm, 0 tracks', 'Favourites, 0 tracks']) {
      expect(await textOf(page, cell(name)), name).toBeGreaterThan(4.5);
      await expect(cell(name)).toHaveCSS('opacity', '0.83'); // less than at rest, and still dimmed
    }
    const mood = page.getByRole('dialog').getByText('Calm', { exact: true }).first();
    await expect(mood).toHaveCSS('color', 'rgb(161, 150, 139)'); // as at rest
  });

  test('what cannot be pressed is dimmed less', async ({ page }) => {
    await open(page, [LEFT, RIGHT]);
    await expect(page.getByRole('button', { name: 'Previous' })).toHaveCSS('opacity', '0.7');
  });
});

/** Three new tracks, in the place of the server's. */
const NEW = ['one', 'two', 'three'].map((name) => track(name));

/** Its ring is as strong as any, and beside that nothing tells it from one without the focus. */
async function isDimmedButForItsRing(page: Page, button: Locator) {
  await expect(button).toBeFocused();
  await expect(button).toHaveAttribute('aria-disabled', 'true');
  expect(await ringOf(page, button)).toBeGreaterThan(3);
  const { x, y, width, height } = await placeOf('it', button);
  // All of it but its corners, over which the round ones of the ring go.
  const places = [
    { name: 'from edge to edge', x, y: y + 12, width, height: height - 24 },
    { name: 'from top to bottom', x: x + 12, y, width: width - 24, height },
  ];
  const focused = await page.screenshot();
  // Its text lies over its fill here, and both are dimmed: that is a trace lighter than the two dimmed together.
  // On ARM, as a Mac has it, Chrome rounds such a fill with round corners up by one more than on x86: 33, and not 32. There
  // one value on the edge of the heart differs by 5.
  const tolerance = process.arch === 'arm64' ? 5 : 4;
  await button.evaluate((button: HTMLElement) => {
    button.blur();
  });
  expect(await differences(page, focused, await page.screenshot(), places, tolerance)).toEqual([]);
}

test('a verdict that judged the last track keeps a focus ring that is seen', async ({ page }) => {
  await answerAudition(page, NEW);
  await page.goto('/make/audition');
  const like = panel(page).getByRole('button', { name: 'Like' });
  await like.focus();
  for (const { name } of NEW) {
    await expect(panel(page).getByRole('heading')).toHaveText(name);
    await page.keyboard.press('Enter');
  }
  await expect(panel(page).getByRole('heading')).toHaveText('No track is new');
  await isDimmedButForItsRing(page, like);
});

test('a button that waits for the server keeps a focus ring that is seen', async ({ page }) => {
  await answerMake(page, { news: RUNNING });
  const { free, letGo } = gate();
  await page.route('/api/session/*/stop', async (route) => {
    await free;
    await route.fulfill({ status: 204 });
  });
  await page.goto('/make');
  const stop = page.getByRole('button', { name: 'Stop now' });
  await stop.focus();
  await page.keyboard.press('Enter');
  await isDimmedButForItsRing(page, stop);
  letGo();
});
