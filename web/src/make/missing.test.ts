import { expect, test } from 'vitest';

import type { Session } from '../session/api';
import { partsOf } from './batch';
import { NOTHING_CHOSEN } from './choice';
import { PRESETS, session, track } from './fakeServer';
import { batchOf, missingFrom } from './missing';

/** What the batch would ask for, of what the session did not make. */
const askedAgain = (session: Session, presets = PRESETS) =>
  partsOf(presets, { ...NOTHING_CHOSEN, ...missingFrom(session, presets) });

const OWN = { preset: null, prompt: 'rain on a roof', tempo: 62, length: 120 };

test('only what was not made is chosen, each preset with its count', () => {
  const ended = session({
    tracks: [
      track(1, { state: 'made' }),
      track(2, { state: 'failed' }),
      track(3, { state: 'not made' }),
    ],
  });

  const { name, ...glass } = PRESETS[0] ?? {};
  expect(askedAgain(ended)).toEqual([
    { name, edited: false, asked: { preset: name, ...glass, count: 2 } },
  ]);
});

test('a track that is copied and not measured yet is not one to make again', () => {
  const ended = session({
    over: true,
    tracks: [track(1, { state: 'measuring' }), track(2, { state: 'not made' })],
  });

  expect(askedAgain(ended).map(({ asked }) => asked.count)).toEqual([1]);
});

test('the limit and the highest price are those that were confirmed', () => {
  const ended = session({ limit: 0.4, highest_price: 1 });

  expect(missingFrom(ended, PRESETS)).toMatchObject({ limit: '0.40', highestPrice: '1.00' });
});

test('an edit for the run and prompts of their own are there again', () => {
  const ended = session({
    tracks: [
      track(1, { state: 'not made', prompt: 'brighter' }),
      track(2, { state: 'not made', ...OWN }),
      track(3, { state: 'not made', ...OWN }),
      track(4, { state: 'not made', ...OWN, prompt: 'wind' }),
    ],
  });

  expect(
    askedAgain(ended).map(({ name, edited, asked }) => [name, edited, asked.prompt, asked.count]),
  ).toEqual([
    ['Glass grid', true, 'brighter', 1],
    ['New prompt 1', false, 'rain on a roof', 2],
    ['New prompt 2', false, 'wind', 1],
  ]);
  expect(askedAgain(ended)[1]?.asked).toMatchObject({ tempo: 62, length: 120 });
});

test('a preset that is gone, or another one now, comes back as a prompt of its own', () => {
  const ended = session({ tracks: [track(1, { state: 'not made' })] });
  const other = PRESETS.map((preset) => ({ ...preset, tempo: 90 }));

  for (const presets of [[], other]) {
    const [part, ...rest] = askedAgain(ended, presets);
    expect(rest).toEqual([]);
    expect(part?.asked).toEqual({
      preset: null,
      prompt: 'the prompt of Glass grid',
      category: 'Electronic',
      mood: 'Steady',
      tempo: 120,
      length: 300,
      count: 1,
    });
  }
});

test('no part has more tracks than can be asked for', () => {
  const ended = session({
    tracks: [1, 2, 3, 4, 5, 6, 7].map((number) => track(number, { state: 'not made', ...OWN })),
  });

  expect(askedAgain(ended).map(({ asked }) => asked.count)).toEqual([5, 2]);
});

test('the batch of a session is what it was asked for, track by track, with at most 5 of a kind together', () => {
  const { name, ...glass } = PRESETS[0] ?? {};
  const own = { ...glass, ...OWN };
  const waits = session({
    tracks: [
      ...[1, 2, 3, 4, 5, 6].map((number) => track(number)),
      track(7, OWN),
      track(8),
      track(9, { state: 'made' }),
    ],
  });

  expect(batchOf(waits)).toEqual([
    { preset: name, ...glass, count: 5 },
    { preset: name, ...glass, count: 1 },
    { ...own, count: 1 },
    { preset: name, ...glass, count: 2 },
  ]);
});
