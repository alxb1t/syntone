import { expect, test } from 'vitest';

import { estimate, limitMinutes, making, needed, offerFor } from './estimate';

test('six 5-minute tracks at $0.19 an hour take about 11 minutes and cost $0.04', () => {
  const batch = [
    { length: 300, count: 2 },
    { length: 300, count: 4 },
  ];

  expect(estimate(batch, 0.19)).toEqual({ tracks: 6, minutes: 11, cost: 0.04 });
});

test('a session needs more than its estimate: time to copy each track and to release the GPU', () => {
  // The runner's test on the pretend GPU has the same batch: with a cent less it does not come to its end.
  expect(needed([{ length: 300, count: 6 }], 0.25)).toBe(0.06);
  expect(estimate([{ length: 300, count: 6 }], 0.25).cost).toBe(0.05);
  expect(needed([{ length: 300, count: 20 }], 0.25)).toBe(0.13); // 25 min, 3:20 to copy, 1:10 to release
});

test('a longer track takes longer to make', () => {
  expect(estimate([{ length: 600, count: 1 }], 0.25).minutes).toBe(7);
});

test('the time of the making is said for each track while they are equally long', () => {
  expect(making([{ length: 300, count: 6 }])).toBe('6 × about 1 min');
  expect(making([{ length: 420, count: 1 }])).toBe('1 × about 1.4 min');
  expect(making([{ length: 60, count: 2 }])).toBe('2 × about 0.2 min');
  expect(
    making([
      { length: 300, count: 1 },
      { length: 600, count: 3 },
    ]),
  ).toBe('about 7 min');
});

test('a limit of $0.25 is reached after 79 minutes at $0.19 an hour', () => {
  expect(limitMinutes(0.25, 0.19)).toBe(79);
});

test('the GPU of the estimate is the first in stock up to the price, else the first up to it', () => {
  const dear = { gpu: 'dear', price: 0.5, in_stock: true };
  const gone = { gpu: 'gone', price: 0.2, in_stock: false };
  const there = { gpu: 'there', price: 0.3, in_stock: true };

  expect(offerFor([dear, gone, there], 0.3)).toBe(there);
  expect(offerFor([dear, gone], 0.3)).toBe(gone);
  expect(offerFor([dear], 0.3)).toBeUndefined();
});
