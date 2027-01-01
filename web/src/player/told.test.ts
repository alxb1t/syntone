import { expect, test } from 'vitest';

import { fakeTrack } from './fakeTrack';
import { ALL } from './heldServer';
import type { PlayerState } from './player';
import { toldOf } from './told';

const library = {
  categories: [],
  moods: [],
  tracks: ['a', 'b', 'c', 'd'].map((id) => fakeTrack(id)),
  not_for_me: [],
  selection: ALL,
  pulses: {},
  revision: '',
};
const after = (cannotPlay: string[], changes: Partial<PlayerState> = {}) => ({
  library,
  isBroken: false,
  isAudition: false,
  cannotPlay: new Set(cannotPlay),
  ...changes,
});

test.each([
  [[], ''],
  [['b'], 'B cannot be played.'],
  [['b', 'a'], 'B and another track cannot be played.'],
  [['c', 'b', 'a'], 'C and 2 other tracks cannot be played.'],
  [['d', 'c', 'b', 'a'], 'D and 3 other tracks cannot be played.'],
])('of %j it tells: %s', (cannotPlay, text) => {
  expect(toldOf(after(cannotPlay))).toEqual({ text, isForOK: text !== '' });
});

test('once the music has stopped no track is named, nor is any at fault when the server is', () => {
  const broken = after(['a', 'b'], { isBroken: true });
  const none = 'None of these tracks can be played.';
  expect(toldOf(broken)).toEqual({ text: none, isForOK: false });
  const away = 'Syntone does not answer.';
  expect(toldOf(broken, away)).toEqual({ text: away, isForOK: false });
  expect(toldOf(after(['a']), away).text).toBe('A cannot be played.'); // the music goes on
});

test('in an audition the page tells by itself that its track cannot be played', () => {
  expect(toldOf(after(['a'], { isAudition: true, isBroken: true })).text).toBe('');
  expect(toldOf(after(['a'], { isAudition: true })).text).toBe('A cannot be played.');
});
