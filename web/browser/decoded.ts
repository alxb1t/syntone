/** Counts the tracks that the app has decoded: each is large. */

import type { Page } from '@playwright/test';

/** Chrome has to be told that a page may have its memory looked through: `test.use({ launchOptions: WITH_GC })`. */
export const WITH_GC = { args: ['--js-flags=--expose-gc'] };

type Counted = Window & {
  decoded?: WeakRef<AudioBuffer>[];
  most?: number;
  gc?: (how: { execution: 'async' }) => Promise<void>;
};

/**
 * From the next page on. Gives how many were decoded so far, how many of those are still in memory, and how many there
 * were at the most: in memory or being decoded, whenever another one began. The last one needs `WITH_GC`.
 */
export async function countDecoded(page: Page) {
  await page.addInitScript(() => {
    const decoded: WeakRef<AudioBuffer>[] = [];
    const counted: Counted = Object.assign(window, { decoded, most: 0 });
    let running = 0;
    const decode = Reflect.get(BaseAudioContext.prototype, 'decodeAudioData');
    BaseAudioContext.prototype.decodeAudioData = async function (file) {
      running++;
      try {
        // Else what the page does just now is taken for a hold. Twice: Chrome may have begun to look through the memory
        // already, and the first one only ends that, with what was let go of since still in it.
        await counted.gc?.({ execution: 'async' });
        await counted.gc?.({ execution: 'async' });
        const left = decoded.filter((audio) => audio.deref()).length;
        counted.most = Math.max(counted.most ?? 0, left + running);
        const audio = await decode.call(this, file);
        decoded.push(new WeakRef(audio));
        return audio;
      } finally {
        running--;
      }
    };
  });
  const counts = () =>
    page.evaluate(() => {
      const { decoded = [], most } = window as Counted;
      return { all: decoded.length, left: decoded.filter((audio) => audio.deref()).length, most };
    });
  return {
    decoded: async () => (await counts()).all,
    inMemory: async () => {
      await page.requestGC();
      return (await counts()).left;
    },
    most: async () => (await counts()).most,
  };
}
