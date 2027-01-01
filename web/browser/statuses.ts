import { expect, type Locator, type Page } from '@playwright/test';

/**
 * A screen reader reads what a status says when its text changes, and often nothing of a status that is new: so each is
 * in the page before it has something to say.
 */

/** Marks each status in which nothing is said yet. */
export const markEmpty = (page: Page) =>
  page.getByRole('status').evaluateAll((all) => {
    for (const one of all) if (!one.textContent) one.setAttribute('data-was', 'empty');
  });

/** One that was there before says it now, and no other. Of what is behind a dialog, a screen reader knows nothing. */
export async function isSaidOnce(place: Page | Locator, words: string) {
  const says = place.getByRole('status').filter({ hasText: words });
  await expect(says).toHaveCount(1);
  await expect(says).toHaveAttribute('data-was', 'empty');
}
