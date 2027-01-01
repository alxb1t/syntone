import type { Page } from '@playwright/test';

/** A key as the browser tells it: what it types, and where it is, by its name on a US keyboard. */
export type Key = [types: string, place: string];

/** Presses keys of any keyboard. Playwright knows the American one only. */
export async function pressKeys(page: Page, ...keys: Key[]) {
  const session = await page.context().newCDPSession(page);
  for (const [key, code] of keys) {
    const text = key.length === 1 ? key : undefined; // another has a name, and types nothing
    await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, text });
    await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code });
  }
  await session.detach();
}
