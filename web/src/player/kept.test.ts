import { afterEach, expect, test, vi } from 'vitest';

import { keep, kept } from './kept';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

const isNumber = (value: unknown) => typeof value === 'number';

test('what is kept is there again', () => {
  keep('volume', 40);
  expect(kept('volume', isNumber)).toBe(40);
});

test('nothing, and what is no such thing, is not there', () => {
  expect(kept('volume', isNumber)).toBeUndefined();
  localStorage.setItem('syntone.volume', '"loud"');
  expect(kept('volume', isNumber)).toBeUndefined();
  localStorage.setItem('syntone.volume', '{');
  expect(kept('volume', isNumber)).toBeUndefined();
});

test('a browser that keeps nothing stops nothing', () => {
  const refuse = () => {
    throw new DOMException('no room', 'SecurityError');
  };
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse);
  keep('volume', 40);
  expect(kept('volume', isNumber)).toBeUndefined();
});
