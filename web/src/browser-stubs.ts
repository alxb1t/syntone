/** What the browser has and jsdom, where the tests of the parts run, has not. `vite.config.ts` loads it first. */

Element.prototype.scrollIntoView = () => undefined;
Element.prototype.getAnimations = () => [];
Object.assign(globalThis, {
  matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
  ResizeObserver: class {
    observe = () => undefined;
    disconnect = () => undefined;
  },
});
