import { expect, test } from 'vitest';

import { type Audition, goTo, NOTHING_YET, withTracks, withVerdict } from './rule';
import { track } from './fakeTracks';
import { AuditionOrder } from './order';

/** An order on a page with these tracks, which is at the first new one. */
function on(...tracks: ReturnType<typeof track>[]) {
  const page = { audition: withTracks(NOTHING_YET, tracks) };
  const order = new AuditionOrder({
    audition: () => page.audition,
    goneTo: (id) => {
      page.audition = goTo(page.audition, id);
    },
    toNextNew: () => undefined,
    toCardBefore: () => undefined,
    seek: (from) => {
      order.begin(from);
    },
  });
  order.begin();
  /** What a press does. */
  const press = (change: (audition: Audition) => Audition) => {
    page.audition = change(page.audition);
    order.begin();
  };
  return { page, order, press };
}
const three = () => on(track('a'), track('b'), track('c'));
const cannot = (...ids: string[]) => new Set(ids);

test('the track of the page has its turn, past its intro, and then the next new one', () => {
  const { page, order } = on(track('a'), track('b', 'kept'), { ...track('c'), length: 60 });
  expect(order.current).toEqual({ id: 'a', from: 45 });
  expect(order.next()).toEqual({ id: 'c', from: 0 });
  expect(order.next()).toBe(order.next());

  const next = order.next();
  order.forward();
  expect(order.current).toBe(next);
  expect(page.audition.current).toBe('c');
  expect(order.next()?.id).toBe('a');
});

test('without a track there is no turn', () => {
  const { order } = on(track('a', 'kept'));
  expect(order.current).toBeUndefined();
  expect(order.next()).toBeUndefined();
  order.forward();
  expect(order.current).toBeUndefined();
});

test.each(['new', 'kept'] as const)(
  'one that is %s comes again when no other is new',
  (verdict) => {
    const { order, press } = on(track('a', verdict), track('b', 'liked'));
    press((audition) => goTo(audition, 'a'));
    const { current } = order;
    expect(order.next()).toEqual({ id: 'a', from: 45 });
    expect(order.next()).not.toBe(current);
    order.forward();
    expect(order.current).not.toBe(current);
  },
);

test('a press begins another turn, and the one after it too, though the track is the same', () => {
  const { order, press } = three();
  const [current, next] = [order.current, order.next()];
  press((audition) => audition);
  expect(order.current).toEqual(current);
  expect(order.current).not.toBe(current);
  expect(order.next()).toEqual(next);
  expect(order.next()).not.toBe(next);
});

test('sought, a track has another turn from there, with a shorter fade', () => {
  const { order } = three();
  const { current } = order;
  order.begin(120);
  expect(order.current).toMatchObject({ id: 'a', from: 120 });
  expect(order.current?.fade).toBeLessThan(1);
  expect(order.current).not.toBe(current);
});

test('the next one is another when that was judged meanwhile', () => {
  const { page, order } = three();
  order.next();
  page.audition = withVerdict(page.audition, 'b', 'not for me');
  expect(order.next()?.id).toBe('c');
});

test('a next one that cannot be played is passed by, until a press', () => {
  const { page, order, press } = three();
  expect(order.next(cannot('b'))?.id).toBe('c');
  expect(order.next()?.id).toBe('c');
  order.forward();
  expect(page.audition.current).toBe('c');
  expect(order.next()?.id).toBe('a');
  press((audition) => goTo(audition, 'a'));
  expect(order.next()?.id).toBe('b');
});

test('at the current one that cannot be played it stays, and tries that again', () => {
  const { page, order } = three();
  order.passOver(cannot('a'));
  expect(order.current).toBeUndefined();
  order.forward();
  expect(order.current).toEqual({ id: 'a', from: 45 });
  expect(page.audition.current).toBe('a');
});

test('when no other can be played either, there is no next one after it', () => {
  const { order } = three();
  expect(order.next(cannot('a', 'b', 'c'))).toBeUndefined();
});

test('there is a previous one while there is a card before', () => {
  const { order, press } = three();
  expect(order.hasPrevious).toBe(false);
  press((audition) => goTo(audition, 'b'));
  expect(order.hasPrevious).toBe(true);
});

test('it says what the player shows of a track', () => {
  const { order } = on(track('a', 'liked'), track('b'));
  expect(order.track('a')).toMatchObject({ name: 'a', mood: 'Steady', liked: true });
  expect(order.track('b')?.liked).toBe(false);
  expect(order.track('z')).toBeUndefined();
});
