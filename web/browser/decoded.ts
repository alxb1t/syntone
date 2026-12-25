/** Counts the tracks that the app has decoded: each is large. */

import type { Page } from '@playwright/test';

/** From the next page on. Gives how many were decoded so far, and how many of those are still in memory. */
export async function countDecoded(page: Page) {
  await page.addInitScript(() => {
    const decoded: WeakRef<AudioBuffer>[] = [];
    Object.assign(window, { decoded });
    const decode = Reflect.get(BaseAudioContext.prototype, 'decodeAudioData');
    BaseAudioContext.prototype.decodeAudioData = async function (file) {
      const audio = await decode.call(this, file);
      decoded.push(new WeakRef(audio));
      return audio;
    };
  });
  const counts = () =>
    page.evaluate(() => {
      const { decoded } = window as unknown as { decoded: WeakRef<AudioBuffer>[] };
      return { all: decoded.length, left: decoded.filter((audio) => audio.deref()).length };
    });
  return {
    decoded: async () => (await counts()).all,
    inMemory: async () => {
      await page.requestGC();
      return (await counts()).left;
    },
  };
}
