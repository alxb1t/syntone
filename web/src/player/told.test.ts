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
  isByServer: false,
  isAudition: false,
  cannotPlay: new Set(cannotPlay),
  isChoiceUnsaved: false,
  notSaved: new Set<string>(),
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

test.each([
  [['b'], 'B was not saved.'],
  [['b', 'a'], 'B and another track were not saved.'],
  [['d', 'c', 'b', 'a'], 'D and 3 other tracks were not saved.'],
])('of %j that were not saved it tells: %s', (notSaved, text) => {
  expect(toldOf(after([], { notSaved: new Set(notSaved) }))).toEqual({ text, isForOK: true });
});

test('all that went wrong is told at once, in one order', () => {
  const all = { isChoiceUnsaved: true, notSaved: new Set(['b', 'deleted']) };
  expect(toldOf(after(['a'], all)).text).toBe(
    'A cannot be played. The last choice was not saved. B was not saved.',
  );
  expect(toldOf(after(['a'], { ...all, isBroken: true }))).toEqual({
    text: 'None of these tracks can be played. The last choice was not saved. B was not saved.',
    isForOK: true,
  });
});

test('once the music has stopped no track is named, nor is any at fault when the server is', () => {
  const broken = after(['a', 'b'], { isBroken: true, isByServer: true });
  const none = 'None of these tracks can be played.';
  expect(toldOf(broken)).toEqual({ text: none, isForOK: false });
  const away = 'Syntone does not answer.';
  expect(toldOf(broken, away)).toEqual({ text: away, isForOK: false });
  // The tracks are at fault, whether the server answers now or not.
  expect(toldOf({ ...broken, isByServer: false }, away)).toEqual({ text: none, isForOK: false });
  expect(toldOf(after(['a']), away).text).toBe('A cannot be played.'); // the music goes on
});

test('in an audition the page tells by itself that its track cannot be played', () => {
  expect(toldOf(after(['a'], { isAudition: true, isBroken: true })).text).toBe('');
  expect(toldOf(after(['a'], { isAudition: true })).text).toBe('A cannot be played.');
});
