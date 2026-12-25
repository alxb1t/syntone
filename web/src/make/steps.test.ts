import { expect, test } from 'vitest';

import type { Session, SessionStep } from '../session/api';
import { session, track } from './fakeServer';
import { progress, stepsShown } from './steps';

type Stretch = [name: SessionStep['name'], track: number | null, started: number];

/** A session of two tracks whose last step goes on; once it is released, that has ended. */
function after(stretches: Stretch[], clock: number, changes: Partial<Session> = {}) {
  const steps = stretches.map(([name, track, started], index) => ({
    name,
    track,
    started,
    ended: stretches[index + 1]?.[2] ?? (changes.state === 'released' ? clock : null),
  }));
  return session({ steps, clock, ...changes });
}

const shown = (session: Session) =>
  stepsShown(session).map(({ words, state, beside }) => [state, words, beside]);

const READY: Stretch[] = [
  ['waiting', null, 0],
  ['starting', null, 1],
  ['loading', null, 10],
];
const RELEASED = {
  state: 'released' as const,
  released_at: new Date(2026, 11, 25, 14, 19).toISOString(),
};
const FIRST_MADE = [track(1, { state: 'made' }), track(2, { state: 'not made' })];

test('at first it waits, and all the rest is to come', () => {
  expect(shown(after([['waiting', null, 0]], 5))).toEqual([
    ['now', 'waiting for a GPU', '0:05'],
    ['to come', 'starting', ''],
    ['to come', 'loading the models', ''],
    ['to come', 'making 2 tracks', ''],
    ['to come', 'copying', ''],
    ['to come', 'done, GPU released', ''],
  ]);
});

test('a track is still being made while an earlier one is copied', () => {
  const copying = after([...READY, ['making', 1, 30], ['copying', 1, 90]], 95);

  expect(shown(copying).slice(2, 5)).toEqual([
    ['done', 'loading the models', '0:20'],
    ['now', 'making track 1 of 2', '1:00'],
    ['to come', 'copying', ''],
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

  expect(shown(after(all, 154)).slice(3)).toEqual([
    ['done', 'making 2 tracks', '1:55'],
    ['now', 'copying', '0:09'],
    ['to come', 'done, GPU released', ''],
  ]);
  const done = after([...all, ['releasing', null, 155]], 160, { ...RELEASED, ending: 'done' });
  expect(shown(done).slice(3)).toEqual([
    ['done', 'making 2 tracks', '1:55'],
    ['done', 'copying 2 tracks', '0:10'],
    ['done', 'done, GPU released', '14:19'],
  ]);
});

const ON_THE_SECOND: Stretch[] = [
  ...READY,
  ['making', 1, 30],
  ['copying', 1, 90],
  ['making', 2, 95],
  ['releasing', null, 120],
];

test('the step that failed says so, and those after it are done all the same', () => {
  const tracks = [track(1, { state: 'made' }), track(2, { state: 'failed' })];
  const failed = after(ON_THE_SECOND, 125, { ...RELEASED, ending: 'failed', tracks });

  expect(shown(failed).slice(2)).toEqual([
    ['done', 'loading the models', '0:20'],
    ['failed', 'making track 2 of 2', 'failed'],
    ['done', 'copying 1 track', '0:05'],
    ['done', 'GPU released', '14:19'],
  ]);
});

test('without a GPU it is the waiting that failed', () => {
  const failed = after([['waiting', null, 0]], 9, { ...RELEASED, ending: 'failed' });

  expect(shown(failed)).toEqual([
    ['failed', 'waiting for a GPU', 'failed'],
    ['left out', 'starting', ''],
    ['left out', 'loading the models', ''],
    ['left out', 'making 2 tracks', ''],
    ['left out', 'copying', ''],
    ['left out', 'done, GPU released', ''],
  ]);
});

test('the step in which it was stopped is not done, nor are those that it did not come to', () => {
  const starting = after([...READY.slice(0, 2), ['releasing', null, 20]], 22, {
    ending: 'stopped',
  });
  expect(shown(starting)).toEqual([
    ['done', 'waiting for a GPU', '0:01'],
    ['cut short', 'starting', '0:19'],
    ['left out', 'loading the models', ''],
    ['left out', 'making 2 tracks', ''],
    ['left out', 'copying', ''],
    ['now', 'releasing the GPU', '0:02'],
  ]);

  const making = after(ON_THE_SECOND, 125, { ...RELEASED, ending: 'limit', tracks: FIRST_MADE });
  expect(shown(making).slice(3)).toEqual([
    ['cut short', 'making track 2 of 2', '1:25'],
    ['done', 'copying 1 track', '0:05'],
    ['done', 'GPU released', '14:19'],
  ]);
});

test('one that was stopped as its last track landed has no step that was cut short', () => {
  const stretches: Stretch[] = [
    ...READY,
    ['making', 1, 30],
    ['copying', 1, 90],
    ['releasing', null, 95],
  ];
  const tracks = [track(1, { state: 'measuring' })];
  const stopped = after(stretches, 100, { ...RELEASED, ending: 'stopped', tracks });

  expect(shown(stopped).slice(3)).toEqual([
    ['done', 'making 1 track', '1:00'],
    ['done', 'copying 1 track', '0:05'],
    ['done', 'GPU released', '14:19'],
  ]);
});

test.each([
  ['a quarter of a minute into a track of 5 minutes', 45, 300, 0.25],
  ['as long into one of 2.5 minutes', 45, 150, 0.5],
  ['later than it should be there', 400, 300, 0.95],
])('the track that is made is as far as the time says: %s', (_, clock, length, share) => {
  const making = after([...READY, ['making', 1, 30]], clock, { tracks: [track(1, { length })] });

  expect(progress(making)).toBeCloseTo(share);
});

test('while no track is made there is no progress', () => {
  expect(progress(after(READY, 20))).toBeNull();
  expect(progress(after([...READY, ['making', 1, 30], ['copying', 1, 90]], 95))).toBeNull();
});
