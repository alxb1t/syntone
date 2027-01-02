import { expect, type Page } from '@playwright/test';

import { comeBy, test } from './app';
import { names, openLists, removed } from './libraryPage';
import { bar, gate, give, LEFT, noChance, press, type Tone } from './music';

/**
 * Library with more rows than are in view. Only those near the view have their controls, and the operator does not find
 * out: the browser's search, the keys, the focus and the scroll bar are as if all of them had.
 */

const COUNT = 300;
/** As the design has it, with the line under it. */
const ROW = 49;
const t = (i: number) => `t${String(i)}`;
const TONES: Tone[] = Array.from({ length: COUNT }, (_, i) => ({
  ...LEFT,
  name: t(i),
  liked: true,
  mood: i === 200 ? 'Driving' : 'Calm',
}));
const REMOVED = { ...LEFT, name: 'x', removed_at: '2026-12-09T12:00:00Z' };

test.beforeEach(async ({ page }) => {
  await noChance(page);
  await openLists(page);
  await page.setViewportSize({ width: 1360, height: 700 });
  await give(page, [...TONES, REMOVED]);
  await page.goto('/library');
  await expect(names(page)).toHaveText(TONES.map(({ name }) => name));
});

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const keys = async (page: Page, ...pressed: string[]) => {
  for (const key of pressed) await page.keyboard.press(key);
};

/**
 * Presses a key that scrolls, and waits until that has ended. Chrome takes such a key before a scroll and during it, but
 * between its last picture and its end it drops it, on any page: the view may be there, and the next key come too early.
 */
const scrollBy = async (page: Page, key: string) => {
  const scroll = await page.evaluateHandle(() => {
    const scroll = { hasEnded: false };
    window.addEventListener('scrollend', () => (scroll.hasEnded = true), { once: true });
    return scroll;
  });
  await keys(page, key);
  await expect.poll(() => scroll.evaluate(({ hasEnded }) => hasEnded), key).toBe(true);
};

/** Goes there as a wheel does, which takes no focus. */
const scrollTo = (page: Page, where: 'start' | 'middle' | 'end') =>
  page.evaluate((where) => {
    const { scrollHeight } = document.documentElement;
    window.scrollTo(0, { start: 0, middle: scrollHeight / 2, end: scrollHeight }[where]);
  }, where);

/** The rows that are seen, above the bar, and which of them have not all their controls. */
const inView = (page: Page) =>
  page.evaluate(() => {
    const end = document.querySelector('footer')?.getBoundingClientRect().top ?? NaN;
    const rows = [...document.querySelectorAll('[aria-label="Tracks"] tbody tr')].filter((row) => {
      const { top, bottom } = row.getBoundingClientRect();
      return bottom > 0 && top < end;
    });
    const name = (row: Element) => row.querySelector('th')?.textContent;
    const controls = (row: Element) => row.querySelectorAll('button, [role=combobox], select');
    return {
      rows: rows.map(name),
      bare: rows.filter((row) => controls(row).length < 6).map(name),
    };
  });

test('a row has its controls when it is near the view, and its words wherever it is', async ({
  page,
}) => {
  const body = page.getByRole('table', { name: 'Tracks' }).locator('tbody');
  for (const where of ['start', 'middle', 'end'] as const) {
    await scrollTo(page, where);
    await expect.poll(async () => (await inView(page)).bare, where).toEqual([]);
    expect((await inView(page)).rows.length).toBeGreaterThan(8);
    expect(await body.getByRole('button').count()).toBeLessThan(0.5 * COUNT * 4);
    await expect(names(page)).toHaveText(TONES.map(({ name }) => name));
    expect((await body.boundingBox())?.height).toBe(COUNT * ROW); // so the scroll bar tells the truth
  }
});

test('no row is seen without its controls while the page is scrolled, and none of them moves it', async ({
  page,
}) => {
  const seen = await page.evaluate(async () => {
    const tbody = document.querySelector('[aria-label="Tracks"] tbody');
    const end = document.querySelector('footer')?.getBoundingClientRect().top ?? NaN;
    const [bare, jumps]: [string[], number[]] = [[], []];
    for (let y = 0; y < 9000; y += 120) {
      window.scrollTo(0, y); // at each picture, so that it is as quick on any machine
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
      if (window.scrollY !== y) jumps.push(y);
      for (const row of tbody?.children ?? []) {
        const { top, bottom } = row.getBoundingClientRect();
        if (bottom > 0 && top < end && !row.querySelector('button')) bare.push(row.textContent);
      }
    }
    return { bare, jumps };
  });
  expect(seen).toEqual({ bare: [], jumps: [] });
});

test('the browser’s search finds a track by its name and its mood, and its row has its controls', async ({
  page,
}) => {
  const found = () =>
    page.evaluate(() => {
      const row = getSelection()?.anchorNode?.parentElement?.closest('tr');
      return { text: getSelection()?.toString(), name: row?.querySelector('th')?.textContent };
    });
  for (const [text, name] of [
    ['t250', 't250'],
    ['Driving', 't200'], // the filter of this name is found first
  ] as const) {
    await page.evaluate(() => {
      getSelection()?.removeAllRanges();
      window.scrollTo(0, 0);
    });
    // The same search as that of its own field, but for the letters, which count here.
    const search = () =>
      page.evaluate(
        (text) =>
          'find' in window &&
          (window as unknown as { find: (...of: unknown[]) => boolean }).find(text, true),
        text,
      );
    await expect
      .poll(async () => {
        expect(await search(), text).toBe(true);
        return (await found()).name;
      })
      .toBe(name);
    await expect(button(page, `Like ${name}`)).toBeInViewport();
    // What was found is still marked, now that the controls are there.
    expect(await found()).toEqual({ text, name });
  }
});

test('Tab goes on from a row that is out of view, and into the table from both its ends', async ({
  page,
}) => {
  await button(page, 'Play t2').focus();
  await scrollTo(page, 'end');
  await expect(button(page, 'Like t299')).toBeInViewport();
  await expect(button(page, 'Play t2')).toBeFocused();
  await keys(page, 'Tab');
  await expect(page.getByRole('combobox', { name: 'Category of t2', exact: true })).toBeFocused();
  await scrollTo(page, 'end');
  await keys(page, 'Shift+Tab', 'Shift+Tab');
  await expect(button(page, 'Not for me t1')).toBeFocused();

  await scrollTo(page, 'start');
  await button(page, 'Not for me 1').evaluate((button) => {
    button.focus({ preventScroll: true });
  });
  await keys(page, 'Shift+Tab');
  await expect(button(page, 'Not for me t299')).toBeFocused();
  await expect(button(page, 'Not for me t299')).toBeInViewport();

  await button(page, 'Liked').evaluate((button) => {
    button.focus({ preventScroll: true });
  });
  await keys(page, 'Tab');
  await expect(button(page, 'Play t0')).toBeFocused();
  await expect(button(page, 'Play t0')).toBeInViewport();
});

test('the keys lead through many rows, one after the other', async ({ page }) => {
  await button(page, 'Like t0').focus();
  for (let i = 1; i <= 60; i++) {
    await keys(page, 'ArrowDown');
    await expect(button(page, `Like ${t(i)}`)).toBeFocused();
  }
  // Also when the page was scrolled meanwhile.
  await scrollTo(page, 'end');
  await expect(button(page, 'Like t299')).toBeInViewport();
  await keys(page, 'ArrowDown');
  await expect(button(page, 'Like t61')).toBeFocused();
  await expect(button(page, 'Like t61')).toBeInViewport();
  for (let i = 62; i < 82; i++) {
    for (const what of ['Not for me', 'Play', 'Category of', 'Mood of', 'Like']) {
      await keys(page, 'Tab');
      if (what === 'Not for me') await keys(page, 'Tab'); // past Rename
      await expect(page.locator(':focus')).toHaveAttribute(
        'aria-label',
        `${what} ${t(what === 'Not for me' ? i - 1 : i)}`,
      );
    }
  }
  await expect(button(page, 'Like t81')).toBeInViewport();
});

test('End, Home and a page of scrolling lead to rows with their controls', async ({ page }) => {
  for (const [key, name] of [
    ['End', 't299'],
    ['Home', 't0'],
    ['PageDown', ''],
    ['PageDown', ''],
  ] as const) {
    await scrollBy(page, key);
    if (name) await expect(button(page, `Like ${name}`)).toBeInViewport();
    await expect.poll(async () => (await inView(page)).bare, key).toEqual([]);
  }
  await expect.poll(async () => (await inView(page)).rows).not.toContain('t0');
});

test('a row that is in use stays so while it is out of view', async ({ page }) => {
  await button(page, 'Rename t3').click();
  const field = page.getByRole('textbox', { name: 'Rename t3' });
  await page.keyboard.type('Harbor');
  await scrollTo(page, 'end');
  await expect(button(page, 'Like t299')).toBeInViewport();
  await expect(field).toHaveValue('Harbor');
  await expect(field).toBeFocused();

  // The field stays also when the focus is elsewhere, as does a question that waits there for its answer.
  await button(page, 'Not for me t299').focus();
  await keys(page, 'Enter');
  await expect(button(page, 'Play t2')).toHaveCount(0);
  await expect(button(page, 'Save')).toHaveCount(1);
  await scrollTo(page, 'start');
  await expect(button(page, 'Like t0')).toBeInViewport();
  await expect(field).toHaveValue('Harbor');
  await expect(button(page, 'Remove? t299')).toBeFocused();
  await keys(page, 'Enter');
  await expect(names(page)).toHaveCount(COUNT - 1);
  await expect(button(page, 'Not for me t298')).toBeFocused();
  await expect(button(page, 'Not for me t298')).toBeInViewport();

  // And when the table is sorted.
  await press(page, 'Name');
  await expect(page.getByRole('columnheader', { name: 'Name' })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
  await expect(field).toHaveValue('Harbor');
  await field.focus();
  await keys(page, 'Enter');
  await expect(button(page, 'Rename Harbor')).toBeFocused();

  const menu = page.getByRole('combobox', { name: 'Mood of t5', exact: true });
  await menu.focus();
  await scrollTo(page, 'end');
  await expect(button(page, 'Like t298')).toBeInViewport();
  await expect(menu).toBeFocused();
  await expect(menu.locator('option')).toHaveCount(3);

  // One that is in use no more does not take the focus when it comes back into view.
  await button(page, 'Like t298').focus();
  await expect(menu).toHaveCount(0);
  await scrollTo(page, 'start');
  await expect(menu).toBeInViewport();
  await expect(button(page, 'Like t298')).toBeFocused();
});

test('a row whose name was typed or left does not take the focus when it comes back into view', async ({
  page,
}) => {
  await button(page, 'Rename t3').click();
  await keys(page, 'Escape');
  await expect(button(page, 'Rename t3')).toBeFocused();
  await scrollTo(page, 'middle');
  await button(page, 'Rename t150').click();
  const field = page.getByRole('textbox', { name: 'Rename t150' });
  await page.keyboard.type('Harbor');
  await expect(button(page, 'Rename t3')).toHaveCount(0);

  await scrollTo(page, 'start');
  await expect(button(page, 'Rename t3')).toBeInViewport();
  await expect(field).toBeFocused();
  await page.keyboard.type(' two');
  await expect(field).toHaveValue('Harbor two');

  // Nor when its name was saved while it was out of view, and the focus nowhere.
  const { free, letGo } = gate();
  await page.route('/api/tracks/t150/name', async (route) => {
    await free;
    await route.fallback();
  });
  const asked = page.waitForRequest('/api/tracks/t150/name');
  await keys(page, 'Enter');
  await asked;
  await scrollTo(page, 'start'); // what was typed has led back to it
  await button(page, 'Play t5').evaluate((button: HTMLElement) => {
    button.focus();
    button.blur();
  });
  letGo();
  await expect(field).toHaveCount(0);
  await expect(button(page, 'Rename Harbor two')).toHaveCount(0);
  await scrollTo(page, 'middle');
  await expect(button(page, 'Rename Harbor two')).toBeInViewport();
  await expect(page.locator('body')).toBeFocused();
});

test('a row that leaves while it is out of view gives its focus to the one in its place', async ({
  page,
}) => {
  await press(page, 'Favourites');
  await button(page, 'Like t10').focus();
  await keys(page, 'Shift'); // by keyboard
  await scrollTo(page, 'end');
  await expect(button(page, 'Like t299')).toBeInViewport();
  await keys(page, 'Enter');
  await expect(names(page)).toHaveCount(COUNT - 1);
  await expect(button(page, 'Like t11')).toBeFocused();
  await expect(button(page, 'Like t11')).toBeInViewport();
});

test('all rows come back with their words, and the columns are as wide in each of them', async ({
  page,
}) => {
  await press(page, 'Driving');
  await expect(names(page)).toHaveText(['t200']);
  await press(page, 'Any mood');
  await expect(names(page)).toHaveText(TONES.map(({ name }) => name));
  await press(page, 'Name');
  await press(page, 'Name');
  await expect(names(page).last()).toHaveText('t0');
  await expect(names(page)).toHaveText(TONES.map(({ name }) => name).reverse());
  const columns = await page
    .getByRole('table', { name: 'Tracks' })
    .locator('tr')
    .evaluateAll((rows) => {
      const edges = ({ children }: Element) =>
        [...children].map((cell) => cell.getBoundingClientRect().x).join(' ');
      return new Set(rows.map(edges)).size;
    });
  expect(columns).toBe(1);
  await bar(page).waitFor();
});

test('the list of those that are not for me is the same: controls near the view, words everywhere', async ({
  page,
}) => {
  const some = TONES.slice(0, 120).map(({ name }) => ({ ...REMOVED, name: `x${name}` }));
  await give(page, [LEFT, ...some]);
  await page.reload();
  await press(page, 'Not for me 120');
  await expect(removed(page)).toHaveText(some.map(({ name }) => name));
  await expect(button(page, 'Bring back xt0')).toBeInViewport();
  const back = page.getByRole('button', { name: /^Bring back/ });
  expect(await back.count()).toBeLessThan(80);

  // One that is asked about is still asked about, and Tab goes on from it.
  await button(page, 'Delete file xt3').focus();
  await keys(page, 'Enter');
  await scrollTo(page, 'end');
  await expect(button(page, 'Bring back xt119')).toBeInViewport();
  expect(await back.count()).toBeLessThan(80);
  await expect(button(page, 'Delete file? xt3')).toBeFocused();
  await keys(page, 'Enter');
  await expect(removed(page)).toHaveCount(119);
  await expect(button(page, 'Delete file xt4')).toBeFocused();
  await expect(button(page, 'Delete file xt4')).toBeInViewport();
});

test('the list of those that are not for me has its controls also when it comes into view without a scroll', async ({
  page,
}) => {
  const some = Array.from({ length: 200 }, (_, i) => ({ ...REMOVED, name: `x${String(i)}` }));
  await give(page, [...TONES, ...some]);
  await page.reload();
  await press(page, 'Not for me 200');
  await expect(removed(page)).toHaveCount(200);
  await scrollTo(page, 'start');
  await expect(button(page, 'Bring back x3')).toHaveCount(0);

  await press(page, 'Driving'); // one track is left above it
  await expect(names(page)).toHaveText(['t200']);
  await expect(button(page, 'Bring back x3')).toBeInViewport();
  await expect(button(page, 'Bring back x20')).toHaveCount(1); // as after a scroll, two views on
});

test('and when the tracks above it leave one by one, while the page stays as high as it was', async ({
  page,
}) => {
  const gone = TONES.slice(0, 55).map(({ name }) => name);
  const some = Array.from({ length: 200 }, (_, i) => ({ ...REMOVED, name: `x${String(i)}` }));
  await give(page, [...TONES.slice(0, 60), ...some]);
  await page.reload();
  await press(page, 'Not for me 200');
  await expect(removed(page)).toHaveCount(200);
  await scrollTo(page, 'start');
  await page.evaluate(async (names) => {
    for (const label of names.flatMap((name) => [`Not for me ${name}`, `Remove? ${name}`])) {
      const button = () => document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
      while (!button()) await new Promise((resolve) => setTimeout(resolve));
      button()?.click(); // where it is: a mouse would be led there by a scroll
    }
  }, gone);
  await expect(removed(page)).toHaveCount(255);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await expect(button(page, 'Bring back t54')).toBeInViewport();
  await expect(button(page, 'Bring back t30')).toHaveCount(1);
});

test('with larger text alone all rows are higher, and no word leaves its row', async ({ page }) => {
  await give(
    page,
    TONES.map((tone) => ({ ...tone, preset: 'Glass grid' })),
  );
  await page.reload();
  await expect(names(page)).toHaveCount(COUNT);
  // As Safari and Firefox make it: the text is twice as large, and what is measured by it, and nothing else.
  await page.addStyleTag({
    content: `:root:root {
      --t-body-s: 400 26px/40px var(--font);
      --t-label: 500 24px/32px var(--font);
    }`,
  });
  const rows = () =>
    page.evaluate(() => {
      const rows = [...document.querySelectorAll('[aria-label="Tracks"] tbody tr')];
      const heights = new Set(rows.map((row) => row.getBoundingClientRect().height));
      const leave = rows.filter((row) => {
        const { top, bottom } = row.getBoundingClientRect();
        return [...row.querySelectorAll('th span')].some((words) => {
          const at = words.getBoundingClientRect();
          return at.top < top || at.bottom > bottom;
        });
      });
      return { heights: [...heights], leave: leave.map((row) => row.textContent) };
    });
  for (const where of ['middle', 'end', 'start'] as const) {
    await scrollTo(page, where);
    await expect.poll(async () => (await inView(page)).bare, where).toEqual([]);
    const { heights, leave } = await rows();
    expect(leave).toEqual([]);
    expect(heights).toHaveLength(1);
    expect(heights[0]).toBeGreaterThan(ROW);
  }
});

test('a screen reader has every row with its words, and the list under the table', async ({
  playwright,
  server,
}) => {
  // As Chrome is while one runs. Without it, it does not say what is out of view.
  const browser = await playwright.chromium.launch({
    channel: 'chrome',
    args: ['--force-renderer-accessibility'],
  });
  const page = await browser.newPage();
  await comeBy(page.context(), server);
  await give(page, [...TONES, REMOVED]);
  await page.goto(`${server.url}/library`);
  const chrome = await page.context().newCDPSession(page);
  /** The names of all that has this role, as Chrome tells them. */
  const all = async (role: string) => {
    const { nodes } = await chrome.send('Accessibility.getFullAXTree');
    return nodes
      .filter((node) => !node.ignored && node.role?.value === role)
      .map(({ name }) => name?.value as string);
  };
  await expect.poll(() => all('rowheader')).toEqual(TONES.map(({ name }) => name));
  expect(await all('row')).toHaveLength(COUNT + 1);
  // In a far row too: what it was made as, how fast and how long it is, and when.
  expect((await all('cell')).filter((name) => name === '72 bpm')).toHaveLength(COUNT);
  expect(await all('button')).toContain('Not for me 1');
  await browser.close();
});
