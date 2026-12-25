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

  expect(wrongIn([])).toBe('Tick a preset, or add a prompt, to make tracks of it.');
  expect(wrongIn(partsOf(PRESETS, edited))).toBe('The prompt of Glass grid is empty.');
  expect(wrongIn(partsOf(PRESETS, { ...NOTHING_CHOSEN, counts }))).toBeNull();
});

const offer = (price: number, in_stock = true) => ({ gpu: String(price), price, in_stock });

test('a batch fits its limit when it is copied and the GPU released by then', () => {
  const batch = [{ length: 300, count: 6 }];
  const offers = [offer(0.19), offer(0.9)];

  expect(overLimit(batch, 0.05, offers, 0.3)).toBeNull();
  expect(overLimit(batch, 0.04, offers, 0.3)).toBe(
    'With the copying and the release, at $0.19 an hour, this batch needs a limit of $0.05.',
  );
  expect(overLimit(batch, 0.03, offers, 0.3)).toBe(
    'The estimate, $0.04, is over the limit of $0.03.',
  );
});

test('a batch fits its limit also on the dearest GPU that may be taken', () => {
  const batch = [{ length: 300, count: 6 }];
  const offers = [offer(0.19), offer(0.28, false), offer(0.9)];

  expect(overLimit(batch, 0.07, offers, 0.3)).toBeNull();
  expect(overLimit(batch, 0.05, offers, 0.3)).toBe(
    'With the copying and the release, at $0.28 an hour, this batch needs a limit of $0.07.',
  );
  expect(overLimit(batch, 0.05, offers, 0.2)).toBeNull();
  // With none up to the highest price it is the cheapest: that is the one of the estimate.
  expect(overLimit(batch, 0.05, offers, 0.1)).toBeNull();
});
