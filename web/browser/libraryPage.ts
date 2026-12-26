/** What the tests of Library look at, and how they get there. */

import type { Page } from '@playwright/test';

/** The names in the table, from its top. */
export const names = (page: Page) =>
  page.getByRole('table', { name: 'Tracks' }).getByRole('rowheader');

/** The names in the list of those that are not for me, which has to be open. */
export const removed = (page: Page) =>
  page.getByRole('table', { name: 'Not for me' }).getByRole('rowheader');

/** By the top bar, so that the app and its sound go on. */
export const goTo = (page: Page, place: 'Listen' | 'Library') =>
  page.getByRole('banner').getByRole('link', { name: place }).click();

/**
 * On a Mac the list of a menu is one of the system's own, which Chrome without a window never opens, and in which no
 * test can press a key. There the page draws the list instead, and knows as little of what goes on in it as with the
 * system's: no key that is pressed in it, and the focus stays on the menu. How the list is opened, and what comes of a
 * choice, is the app's own code on both. Only on Linux is the list the one that the browser opens by itself.
 */
export async function openLists(page: Page) {
  if (process.platform !== 'darwin') return;
  await page.addInitScript(() => {
    const drawn = new CSSStyleSheet();
    drawn.replaceSync('select, ::picker(select) { appearance: base-select !important }');
    document.adoptedStyleSheets.push(drawn);

    const isInList = (what: unknown): what is HTMLOptionElement =>
      what instanceof HTMLOptionElement;
    for (const type of ['keydown', 'keypress', 'keyup', 'focus', 'blur', 'focusin', 'focusout']) {
      const keep = (event: Event) => {
        const other = event instanceof FocusEvent && event.relatedTarget;
        if (isInList(event.target) || isInList(other)) event.stopImmediatePropagation();
      };
      window.addEventListener(type, keep, true);
    }
    const focused = Object.getOwnPropertyDescriptor(Document.prototype, 'activeElement');
    Object.defineProperty(document, 'activeElement', {
      get: () => {
        const at = focused?.get?.call(document) as Element | null;
        return isInList(at) ? at.closest('select') : at;
      },
    });
  });
}
