/** When the picture moves. How it does, and how it looks, is for the tests in Chrome. */

import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { Background } from './Background';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const shown = (changes: { id?: string | undefined; playing?: boolean; dark?: boolean } = {}) => (
  <Background id="a" hue={200} playing dark={false} {...changes} />
);
const timers = () => vi.getTimerCount();

test('a timer runs only while the music plays', () => {
  const { rerender, unmount } = render(shown({ playing: false }));
  expect(timers()).toBe(0);
  rerender(shown());
  expect(timers()).toBe(1);
  rerender(shown({ dark: true })); // under the open picker too
  expect(timers()).toBe(1);
  rerender(shown({ playing: false }));
  expect(timers()).toBe(0);
  rerender(shown());
  unmount();
  expect(timers()).toBe(0);
});

test('a page that is not seen has none', () => {
  render(shown());
  const sees = (isSeen: boolean) => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(!isSeen);
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
  };
  sees(false);
  expect(timers()).toBe(0);
  sees(true);
  expect(timers()).toBe(1);
});

test('without a track, and with Reduce Motion, there is nothing to move', () => {
  render(shown({ id: undefined }));
  expect(timers()).toBe(0);
  cleanup();
  const reduced = Object.assign(new EventTarget(), { matches: true });
  vi.spyOn(globalThis, 'matchMedia').mockReturnValue(reduced as unknown as MediaQueryList);
  render(shown());
  expect(timers()).toBe(0);
});
