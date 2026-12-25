/** What the browser has and jsdom, where the tests of the parts run, has not. `vite.config.ts` loads it first. */

Object.assign(globalThis, {
  matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
});
