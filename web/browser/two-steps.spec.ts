import { expect, type Page } from '@playwright/test';

import { test } from './app';
import { answerMake } from './makeServer';
import { bar, give, LEFT, noChance, open, press, RIGHT } from './music';

/** What asks before it does something: for how long, and how it is read out. The clock of the page stands still. */

const MINUTE = 60_000;
const OLD = { ...RIGHT, name: 'old', removed_at: '2026-12-09T12:00:00Z' };

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** Each thing that the page has read out, from now on. */
async function listen(page: Page) {
  await page.evaluate(() => {
    const said: string[] = [];
    Object.assign(window, { said });
    for (const status of document.querySelectorAll('[role="status"]')) {
      if (status.textContent) continue; // one that comes with its words is often not read
      new MutationObserver((changes) => {
        for (const { addedNodes, target } of changes) {
          if (target.nodeType === Node.TEXT_NODE) said.push(target.textContent ?? '');
          for (const { textContent } of addedNodes) said.push(textContent ?? '');
        }
      }).observe(status, { childList: true, characterData: true, subtree: true });
    }
  });
}
const said = (page: Page) => () =>
  page.evaluate(() => (window as unknown as { said: string[] }).said);

/** A place with such a button, and its clock stopped. */
const PLACES: {
  where: string;
  to: (page: Page) => Promise<void>;
  first: string;
  second: string;
  question: string;
}[] = [
  {
    where: 'Listen',
    to: (page) => open(page, [LEFT, RIGHT]),
    first: 'Not for me',
    second: 'Remove?',
    question: 'Remove? left',
  },
  {
    where: 'the table of Library',
    to: async (page) => {
      await give(page, [LEFT, RIGHT]);
      await page.goto('/library');
    },
    first: 'Not for me right',
    second: 'Remove? right',
    question: 'Remove? right',
  },
  {
    where: 'the list of those that are not for me',
    to: async (page) => {
      await give(page, [LEFT, OLD]);
      await page.goto('/library');
      await press(page, 'Not for me 1');
    },
    first: 'Delete file old',
    second: 'Delete file? old',
    question: 'Delete file? old',
  },
  {
    where: 'a preset of Make',
    to: async (page) => {
      await answerMake(page);
      await page.goto('/make');
    },
    first: 'Remove Glass grid',
    second: 'Remove? Glass grid',
    question: 'Remove? Glass grid',
  },
];

for (const { where, to, first, second, question } of PLACES) {
  test.describe(where, () => {
    test.beforeEach(async ({ page }) => {
      await page.clock.install();
      await noChance(page);
      await to(page);
      await expect(button(page, first)).toBeVisible();
      await page.clock.pauseAt(Date.now() + 10 * MINUTE);
      await listen(page);
    });

    test('asked by key, the question is read out and waits while the focus stays', async ({
      page,
    }) => {
      const endings = [
        () => page.keyboard.press('Escape'),
        () => page.keyboard.press('Tab'),
        () => page.mouse.click(2, 2),
      ];
      for (const [i, end] of endings.entries()) {
        await button(page, first).focus();
        await page.keyboard.press('Enter');
        await expect(button(page, second)).toBeFocused();
        await expect.poll(said(page)).toEqual(Array(i + 1).fill(question));
        await page.clock.runFor(MINUTE);
        await expect(button(page, second)).toBeFocused();
        await end();
        await expect(button(page, second)).toHaveCount(0);
        await expect(button(page, first)).toBeVisible();
      }
    });

    test('asked with the mouse, it is read out too, and is gone after 4 seconds', async ({
      page,
    }) => {
      await button(page, first).click();
      await expect.poll(said(page)).toEqual([question]);
      await page.clock.runFor(3900);
      await expect(button(page, second)).toBeVisible();
      await page.clock.runFor(100);
      await expect(button(page, first)).toBeVisible();
      await expect(button(page, second)).toHaveCount(0);
    });
  });
}

test('pressed by a screen reader, the button gets the focus, and the question waits', async ({
  page,
}) => {
  await page.clock.install();
  await open(page, [LEFT, RIGHT]);
  await page.clock.pauseAt(Date.now() + 10 * MINUTE);
  await button(page, 'Not for me').evaluate((element: HTMLElement) => {
    element.click();
  });
  await expect(button(page, 'Remove?')).toBeFocused();
  await page.clock.runFor(MINUTE);
  await expect(button(page, 'Remove?')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(button(page, 'Not for me')).toBeVisible();
});

test('the same question, asked by another button, is read out again', async ({ page }) => {
  await noChance(page);
  await give(page, [LEFT, RIGHT]);
  await page.goto('/library');
  await expect(bar(page)).toContainText('left');
  await listen(page);
  await press(page, 'Not for me');
  await expect.poll(said(page)).toEqual(['Remove? left']);
  await press(page, 'Not for me left');
  await expect.poll(said(page)).toEqual(['Remove? left', 'Remove? left']);
});
