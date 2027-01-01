import { expect, test } from 'vitest';

import { overLimit, partsOf, wrongIn } from './batch';
import { NOTHING_CHOSEN } from './choice';
import { PRESETS } from './fakeServer';

const OWN = {
  id: 1,
  prompt: 'rain on a roof',
  category: 'Cinematic',
  mood: 'Calm',
  tempo: 60,
  length: 420,
  count: 2,
};

test('the batch has the ticked presets in their order, as edited, and then the own prompts', () => {
  const choice = {
    ...NOTHING_CHOSEN,
    counts: new Map([
      ['Lantern hours', 1],
      ['Glass grid', 3],
      ['One that was removed', 2],
    ]),
    edits: new Map([['Glass grid', 'brighter']]),
    own: [OWN],
  };

  expect(partsOf(PRESETS, choice)).toEqual([
    {
      name: 'Glass grid',
      edited: true,
      asked: {
        preset: 'Glass grid',
        prompt: 'brighter',
        category: 'Electronic',
        mood: 'Steady',
        tempo: 120,
        length: 300,
        count: 3,
      },
    },
    {
      name: 'Lantern hours',
      edited: false,
      asked: {
        preset: 'Lantern hours',
        prompt: 'the prompt of Lantern hours',
        category: 'Cinematic',
        mood: 'Calm',
        tempo: 100,
        length: 300,
        count: 1,
      },
    },
    {
      name: 'New prompt 1',
      edited: false,
      asked: {
        preset: null,
        prompt: 'rain on a roof',
        category: 'Cinematic',
        mood: 'Calm',
        tempo: 60,
        length: 420,
        count: 2,
      },
    },
  ]);
});

test('an edit of a preset that is not ticked waits, and is not made', () => {
  const choice = { ...NOTHING_CHOSEN, edits: new Map([['Glass grid', 'brighter']]) };

  expect(partsOf(PRESETS, choice)).toEqual([]);
});

test('a batch of nothing, and one with an empty prompt, cannot be made', () => {
  const counts = new Map([['Glass grid', 1]]);
  const edited = { ...NOTHING_CHOSEN, counts, edits: new Map([['Glass grid', ' \n']]) };

  expect(wrongIn([], 45)).toBe('Tick a preset, or add a prompt, to make tracks of it.');
  expect(wrongIn(partsOf(PRESETS, edited), 45)).toBe('The prompt of Glass grid is empty.');
  expect(wrongIn(partsOf(PRESETS, { ...NOTHING_CHOSEN, counts }), 45)).toBeNull();
});

test('a batch of more tracks than the server takes cannot be made', () => {
  const counts = new Map([
    ['Glass grid', 5],
    ['Lantern hours', 2],
  ]);
  const parts = partsOf(PRESETS, { ...NOTHING_CHOSEN, counts, own: [OWN] });

  expect(wrongIn(parts, 9)).toBeNull();
  expect(wrongIn(parts, 8)).toBe('A batch has at most 8 tracks: this one has 9.');
});

const offer = (price: number, kept = 0) => ({ price, beside: 0, kept });

test('a batch fits its limit when it is copied and the GPU released by then', () => {
  const batch = [{ length: 300, count: 6 }];

  expect(overLimit(batch, 0.06, offer(0.19))).toBeNull();
  expect(overLimit(batch, 0.05, offer(0.19))).toBe(
    'With the release, at $0.19 an hour, this batch needs a limit of $0.06.',
  );
  expect(overLimit(batch, 0.04, offer(0.19))).toBe(
    'The estimate, $0.05, is over the limit of $0.04.',
  );
  expect(overLimit(batch, 0.03, undefined)).toBeNull();
});

test('a batch fits its limit also on the dearest GPU that may be taken', () => {
  const batch = [{ length: 300, count: 6 }];
  const others = [offer(0.19), offer(0.28)];

  expect(overLimit(batch, 0.08, offer(0.19), others)).toBeNull();
  expect(overLimit(batch, 0.06, offer(0.19), others)).toBe(
    'The highest price also lets in a GPU at $0.28 an hour. ' +
      'With the release, this batch needs a limit of $0.08 there.',
  );
  expect(overLimit(batch, 0.06, offer(0.19))).toBeNull();
});

test('a batch that has to pay for a slow start, too, needs more, and it says so', () => {
  const batch = [{ length: 300, count: 1 }];

  expect(overLimit(batch, 0.05, offer(0.25, 653))).toBe(
    'With a slow start and the release, at $0.25 an hour, this batch needs a limit of $0.09.',
  );
  expect(overLimit(batch, 0.09, offer(0.25, 653), [offer(0.3, 653)])).toBe(
    'The highest price also lets in a GPU at $0.30 an hour. ' +
      'With a slow start and the release, this batch needs a limit of $0.10 there.',
  );
});
