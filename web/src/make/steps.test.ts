import { expect, test } from 'vitest';

import type { SessionStep } from '../session/api';
import { session, track } from './fakeServer';
import { stepsShown } from './steps';

type Stretch = [name: SessionStep['name'], track: number | null, started: number];

/** A session of two tracks whose last step goes on, or has ended. */
function after(stretches: Stretch[], clock: number, ended = false) {
  const steps = stretches.map(([name, track, started], index) => ({
    name,
    track,
    started,
    ended: stretches[index + 1]?.[2] ?? (ended ? clock : null),
  }));
  return stepsShown(session({ steps, clock, tracks: [track(1), track(2)] })).map(
    ({ words, state, seconds }) => [state, words, seconds],
  );
}

const READY: Stretch[] = [
  ['waiting', null, 0],
  ['starting', null, 1],
  ['loading', null, 10],
];

test('at first it waits, and all the rest is to come', () => {
  expect(after([['waiting', null, 0]], 5)).toEqual([
    ['now', 'waiting for a GPU', 5],
    ['to come', 'starting', null],
    ['to come', 'loading the models', null],
    ['to come', 'making 2 tracks', null],
    ['to come', 'copying', null],
    ['to come', 'done, GPU released', null],
  ]);
});

test('a track is still being made while an earlier one is copied', () => {
  const shown = after([...READY, ['making', 1, 30], ['copying', 1, 90]], 95);

  expect(shown.slice(2, 5)).toEqual([
    ['done', 'loading the models', 20],
    ['now', 'making track 1 of 2', 60],
    ['to come', 'copying', null],
  ]);
});

test('the time of all tracks is in the one step', () => {
  const all: Stretch[] = [
    ...READY,
    ['making', 1, 30],
    ['copying', 1, 90],
    ['making', 2, 95],
    ['copying', 2, 150],
  ];

  expect(after(all, 154).slice(3)).toEqual([
    ['done', 'making 2 tracks', 115],
    ['now', 'copying', 9],
    ['to come', 'done, GPU released', null],
  ]);
  expect(after([...all, ['releasing', null, 155]], 160, true).slice(3)).toEqual([
    ['done', 'making 2 tracks', 115],
    ['done', 'copying', 10],
    ['done', 'done, GPU released', 5],
  ]);
});

test('steps that a session did not come to are neither done nor to come', () => {
  const stopped: Stretch[] = [...READY.slice(0, 2), ['releasing', null, 20]];

  expect(after(stopped, 22)).toEqual([
    ['done', 'waiting for a GPU', 1],
    ['done', 'starting', 19],
    ['left out', 'loading the models', null],
    ['left out', 'making 2 tracks', null],
    ['left out', 'copying', null],
    ['now', 'releasing the GPU', 2],
  ]);
  expect(after([['waiting', null, 0]], 60, true).map(([state]) => state)).toEqual([
    'done',
    ...Array<string>(5).fill('left out'),
  ]);
});
