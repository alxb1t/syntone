import { expect, test } from 'vitest';

import { keyOf } from './keys';

/** With the cases of the Mac app, `mac/Tests/SyntoneKitTests/Views/KeyTests.swift`. */
test.each([
  ['l', 'KeyL', 'l'],
  ['L', 'KeyL', 'l'], // with Caps Lock
  ['1', 'Digit1', '1'],
  // a Cyrillic keyboard, without and with Caps Lock
  ['д', 'KeyL', 'l'],
  ['Д', 'KeyL', 'l'],
  ['т', 'KeyN', 'n'],
  // a French one
  ['&', 'Digit1', '1'],
  ['é', 'Digit2', '2'],
  ["'", 'Digit4', '4'],
  // Dvorak has its L elsewhere
  ['n', 'KeyL', 'n'],
  ['l', 'KeyP', 'l'],
  // the numeric keypad; without Num Lock its keys are others
  ['1', 'Numpad1', '1'],
  ['۱', 'Numpad1', '1'], // a Persian one
  ['End', 'Numpad1', 'End'],
  ['ArrowLeft', 'Numpad4', 'ArrowLeft'],
  ['+', 'NumpadAdd', '+'],
  // what is no letter or digit on a US keyboard either
  [' ', 'Space', ' '],
  ['ж', 'Semicolon', 'ж'],
  // the input method takes the key, or it waits for the next one
  ['Process', 'KeyL', 'Process'],
  ['Dead', 'KeyL', 'Dead'],
])('a key that types %s at %s counts as %s', (key, code, counts) => {
  expect(keyOf(new KeyboardEvent('keydown', { key, code }))).toBe(counts);
});
