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
