import { expect, test } from 'vitest';

import {
  estimate,
  freeButDearer,
  limitFor,
  limitMinutes,
  making,
  needed,
  offerFor,
} from './estimate';

/** A GPU of which the limit pays for nothing but the time that it runs. */
const costs = (price: number) => ({ price, beside: 0, kept: 0 });

test('three 5-minute tracks at $0.28 an hour take as long and cost as much as the first rental did', () => {
  const { minutes, cost } = estimate([{ length: 300, count: 3 }], 0.28);
  expect(minutes).toBeCloseTo(655 / 60, 0); // it ran for 655 seconds
  expect(cost).toBe(0.06); // $0.0509, rounded up
});

test('tracks of several presets are counted together', () => {
  const batch = [
    { length: 300, count: 2 },
    { length: 300, count: 4 },
  ];

  expect(estimate(batch, 0.19)).toEqual(estimate([{ length: 300, count: 6 }], 0.19));
  expect(estimate(batch, 0.19)).toMatchObject({ tracks: 6, cost: 0.05 });
});

test('a session needs more than its estimate: time to release the GPU', () => {
  // The runner's test on the pretend GPU has the same batch: with a cent less it does not come to its end.
  expect(needed([{ length: 300, count: 6 }], costs(0.25))).toBe(0.07);
  expect(estimate([{ length: 300, count: 20 }], 0.25).cost).toBe(0.16);
  expect(needed([{ length: 300, count: 20 }], costs(0.25))).toBe(0.17); // 37:54, and 1:10 to release
});

test('a longer track takes longer to make', () => {
  expect(estimate([{ length: 600, count: 1 }], 0.25).minutes).toBeCloseTo(9.2, 1);
});

test('the time of the making is said for each track while they are equally long', () => {
  expect(making([{ length: 300, count: 6 }])).toBe('6 × about 1.6 min');
  expect(making([{ length: 420, count: 1 }])).toBe('1 × about 2.2 min');
  expect(making([{ length: 60, count: 2 }])).toBe('2 × about 0.3 min');
  expect(
    making([
      { length: 300, count: 1 },
      { length: 600, count: 3 },
    ]),
  ).toBe('about 12 min');
});

test('a limit of $0.25 at $0.19 an hour is reached after 63 minutes on a real GPU, and after 79 on the pretend one', () => {
  // The example of the spec, 6.4: tests/test_runpod_money.py holds its numbers to the server's.
  expect(limitMinutes(0.25, { price: 0.19, beside: 0.0045, kept: 833 })).toBe(63);
  expect(limitMinutes(0.25, costs(0.19))).toBe(79);
});

test('what is billed beside the price, and kept for a slow start and the stop, makes a limit shorter', () => {
  // The dearest of the real ones. The runner's test on the real GPU has the same batch, and these limits.
  const real = { price: 0.28, beside: 0.0045, kept: 833 };

  expect(limitMinutes(0.25, real)).toBe(39);
  expect(needed([{ length: 300, count: 6 }], real)).toBe(0.15);
});

test('the limit to set for a batch is the next step of 5 cents that pays for it', () => {
  const dear = { price: 0.69, beside: 0.0045, kept: 833 };
  expect(needed([{ length: 300, count: 4 }], dear)).toBe(0.32);
  expect(limitFor([{ length: 300, count: 4 }], dear)).toBe(0.35);
  // On a step already.
  const real = { price: 0.28, beside: 0.0045, kept: 833 };
  expect(needed([{ length: 300, count: 6 }], real)).toBe(0.15);
  expect(limitFor([{ length: 300, count: 6 }], real)).toBe(0.15);
});

test('a batch shorter than one track of 5 minutes needs the limit of that one, and its estimate stays its own', () => {
  // The server takes no lower one: tests/test_runpod_money.py holds both to each other.
  for (let cents = 1; cents <= 100; cents++) {
    const gpu = { price: cents / 100, beside: 0.00446, kept: 833 };
    const least = needed([{ length: 300, count: 1 }], gpu);
    for (const batch of [
      [{ length: 60, count: 1 }],
      [{ length: 60, count: 4 }],
      [{ length: 1, count: 1 }],
      [
        { length: 60, count: 2 },
        { length: 100, count: 1 },
      ],
    ]) {
      expect(needed(batch, gpu)).toBe(least);
      expect(limitFor(batch, gpu)).toBeGreaterThanOrEqual(least);
    }
  }
  // The L4 and the A5000, at their prices of today: the server names these limits as the lowest.
  expect(limitFor([{ length: 60, count: 1 }], { price: 0.69, beside: 0.00446, kept: 833 })).toBe(
    0.3,
  );
  expect(limitFor([{ length: 60, count: 1 }], { price: 0.27, beside: 0.00446, kept: 833 })).toBe(
    0.15,
  );

  expect(estimate([{ length: 60, count: 1 }], 0.69)).toEqual({
    tracks: 1,
    minutes: 6 + 60 / 210 + 60 / 1800,
    cost: 0.08,
  });
});

test('the GPU of the estimate is the first in stock up to the price, else the first up to it', () => {
  const dear = { gpu: 'dear', price: 0.5, in_stock: true, beside: 0, kept: 0 };
  const gone = { gpu: 'gone', price: 0.2, in_stock: false, beside: 0, kept: 0 };
  const there = { gpu: 'there', price: 0.3, in_stock: true, beside: 0, kept: 0 };

  expect(offerFor([dear, gone, there], 0.3)).toBe(there);
  expect(offerFor([dear, gone], 0.3)).toBe(gone);
  expect(offerFor([dear], 0.3)).toBeUndefined();
});

test('a dearer GPU is named only when none up to the price is free, and then the cheapest', () => {
  const offer = (gpu: string, price: number, in_stock: boolean) => ({
    ...costs(price),
    gpu,
    in_stock,
  });
  const [gone, dear, dearer] = [
    offer('gone', 0.25, false),
    offer('dear', 0.69, true),
    offer('dearer', 0.89, true),
  ];

  expect(freeButDearer([gone, dearer, dear], 0.3)).toBe(dear);
  expect(freeButDearer([gone, dearer, dear], 0.7)).toBeUndefined();
  expect(freeButDearer([gone], 0.3)).toBeUndefined();
});
