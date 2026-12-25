import { expect, test } from 'vitest';

import { Order } from './order';

const TRACKS = ['a', 'b', 'c', 'd', 'e'];

/** Chance that comes out the same in every run. */
function chance(seed: number) {
  let state = seed;
  return () => {
    state = (state * 16_807) % 2_147_483_647;
    return state / 2_147_483_647;
  };
}

function orderOf(tracks: string[], seed = 1) {
  const order = new Order(chance(seed));
  order.tracks = tracks;
  return order;
}

/** The next `count` tracks. */
function go(order: Order, count: number) {
  return Array.from({ length: count }, () => {
    order.forward();
    return order.current?.id;
  });
}

const SEEDS = Array.from({ length: 50 }, (_, i) => i + 1);

test('every track plays once before one plays again, round after round', () => {
  for (const seed of SEEDS) {
    const order = orderOf(TRACKS, seed);
    for (let round = 0; round < 4; round++) {
      expect(go(order, TRACKS.length).sort()).toEqual(TRACKS);
    }
  }
});

test('the rounds differ', () => {
  const order = orderOf(TRACKS);
  expect(new Set(SEEDS.map(() => go(order, TRACKS.length).join(''))).size).toBeGreaterThan(20);
});

test('no track plays twice in a row, across the rounds neither', () => {
  for (const seed of SEEDS) {
    const played = go(orderOf(['a', 'b', 'c'], seed), 30);
    expect(played.filter((id, i) => id === played[i - 1])).toEqual([]);
  }
});

test('one track alone comes again and again, each time in its own turn', () => {
  const order = orderOf(['a']);
  order.forward();
  const first = order.current;
  order.forward();
  expect(order.current).toEqual(first);
  expect(order.current).not.toBe(first);
});

test('without a track there is no turn', () => {
  const order = orderOf([]);
  order.forward();
  expect(order.current).toBeUndefined();
});

test('the next one is known before its turn, and stays', () => {
  const order = orderOf(TRACKS);
  order.forward();
  const next = order.next();
  expect(order.next()).toBe(next);
  order.forward();
  expect(order.current).toBe(next);
});

test('it goes back to the first, and forward again the same way', () => {
  const order = orderOf(TRACKS);
  const played = go(order, 7);

  const back = [];
  while (order.hasPrevious) {
    order.back();
    back.push(order.current?.id);
  }
  expect(back).toEqual(played.slice(0, -1).reverse());
  expect(order.back()).toBe(false);
  expect(order.current?.id).toBe(played[0]);

  expect(go(order, 6)).toEqual(played.slice(1));
});

test('the next one is not one of those that cannot be played', () => {
  const order = orderOf(TRACKS);
  order.forward();
  const cannot = new Set<string>();
  for (let next = order.next(cannot); cannot.size < 4; next = order.next(cannot)) {
    expect(next?.id).not.toBe(order.current?.id); // while there is another
    cannot.add(next?.id ?? '');
  }
  expect(order.next(cannot)?.id).toBe(order.current?.id);
  cannot.add(order.current?.id ?? '');
  expect(order.next(cannot)).toBeUndefined();
});

test('one that could not be played as the next one is tried again only in the next round', () => {
  for (const seed of SEEDS) {
    const order = orderOf(TRACKS, seed);
    order.forward();
    const first = order.current?.id;
    const cannot = order.next()?.id ?? '';
    order.next(new Set([cannot]));
    expect([first, ...go(order, 3), cannot].sort()).toEqual(TRACKS);
  }
});

test('a current one that cannot be played is passed over the way it was going', () => {
  const order = orderOf(TRACKS);
  const [first, second, third] = go(order, 3);

  order.back();
  order.passOver(new Set([second ?? '']));
  expect(order.current?.id).toBe(first);
  // The first one neither: back there is none left, so it is forward.
  order.passOver(new Set([first ?? '', second ?? '']));
  expect(order.current?.id).toBe(third);
  expect(order.hasPrevious).toBe(false);

  const [fourth] = go(order, 1);
  order.passOver(new Set([fourth ?? '']));
  expect([third, fourth]).not.toContain(order.current?.id);
  order.back();
  expect(order.current?.id).toBe(third);
});

test('when none can be played, none is current', () => {
  const order = orderOf(['a', 'b']);
  order.forward();
  const cannot = new Set([order.current?.id ?? '']);
  order.passOver(cannot);
  expect(order.current).toBeDefined();
  cannot.add(order.current?.id ?? '');
  order.passOver(cannot);
  expect(order.current).toBeUndefined();
  order.forward(); // another try
  expect(order.current).toBeDefined();
});

test('a next one that is no longer among the tracks gives its turn to another', () => {
  const order = orderOf(['a', 'b', 'c']);
  order.forward();
  const { current } = order;
  const next = order.next()?.id;
  order.tracks = order.tracks.filter((id) => id !== next);
  expect(order.next()?.id).not.toBe(next);
  expect(order.current).toBe(current);

  // The current one plays on, and then there is none; back it is still there.
  order.tracks = [];
  expect(order.next()).toBeUndefined();
  expect(order.current).toBe(current);
  order.forward();
  expect(order.current).toBeUndefined();
  order.back();
  expect(order.current).toBe(current);
});

test('forgets what played before the current one, and only that', () => {
  const order = orderOf(TRACKS);
  const played = go(order, 3);
  const { current } = order;
  const next = order.next();
  order.forget();
  expect(order.hasPrevious).toBe(false);
  expect(order.back()).toBe(false);
  expect(order.current).toBe(current);
  expect(order.next()).toBe(next);
  // The shuffle goes on: the others of this round come first.
  expect([...played, ...go(order, 2)].sort()).toEqual(TRACKS);
});

test('a track that played is not played again until all others of its tracks have, whichever were chosen between', () => {
  for (const seed of SEEDS) {
    const order = orderOf(TRACKS, seed);
    const before = go(order, 2);
    // A choice of which some have played: first come the others. Then it goes round and round.
    const some = [before[0] ?? '', ...TRACKS.filter((id) => !before.includes(id)).slice(0, 1)];
    order.tracks = some;
    expect(go(order, 1)).toEqual([some[1]]);
    go(order, 4);
    // Back to all: the one that was not among these has not been forgotten.
    order.tracks = TRACKS;
    expect(go(order, 2)).not.toContain(before[1]);
  }
});

test('also when the next one is always known before its turn, as in the player', () => {
  const all = [...TRACKS, 'f', 'g', 'h', 'i', 'j'];
  const some = ['a', 'b', 'c'];
  for (const seed of SEEDS) {
    for (let before = 1; before <= 8; before++) {
      const order = orderOf(all, seed);
      const played: string[] = [];
      const play = () => {
        order.forward();
        played.push(order.current?.id ?? '');
        order.next();
      };
      while (played.length < before) play();
      order.tracks = some;
      const left = some.filter((id) => !played.includes(id)).length;
      for (let i = 0; i < Math.min(left, 1 + (seed % 3)); i++) play();
      order.tracks = all;
      while (played.length < all.length) play();
      expect(played.sort(), `seed ${String(seed)}, ${String(before)} before`).toEqual(all);
    }
  }
});

test('after the current one is removed the next one plays, and going back passes it by', () => {
  const order = orderOf(TRACKS);
  const [first, second, third] = go(order, 3);
  const next = order.next();

  order.remove(third ?? '');
  expect(order.current).toBe(next);
  expect(order.tracks).not.toContain(third);
  order.back();
  expect(order.current?.id).toBe(second);
  order.back();
  expect(order.current?.id).toBe(first);
  expect(go(order, 20)).not.toContain(third);
});

test('a removed track is gone from the turns before and after the current one', () => {
  const order = orderOf(['a', 'b', 'c']);
  const played = go(order, 7);
  order.back();
  order.back();
  const { current } = order;
  const other = played.find((id) => id !== current?.id) ?? '';

  order.remove(other);
  expect(order.current).toBe(current);
  const back = [];
  while (order.back()) back.push(order.current?.id);
  expect(back.reverse()).toEqual(played.slice(0, 4).filter((id) => id !== other));
  expect(go(order, 10)).not.toContain(other);
});

test('after the last track is removed none is current, until there are tracks again', () => {
  const order = orderOf(['a', 'b']);
  const [first, second] = go(order, 2);
  order.remove(first ?? '');
  expect(order.current?.id).toBe(second);
  order.remove(second ?? '');
  expect(order.current).toBeUndefined();
  order.forward();
  expect(order.current).toBeUndefined();

  order.tracks = ['c'];
  expect(go(order, 1)).toEqual(['c']);
});

test('tracks that come while it plays join the round, and a next one that would play again gives way', () => {
  const some = ['a', 'b', 'c'];
  for (const seed of SEEDS) {
    for (let before = 1; before <= 6; before++) {
      const order = orderOf(some, seed);
      const played = go(order, before);
      const { current } = order;
      const next = order.next();
      order.tracks = TRACKS;
      expect(order.current).toBe(current);
      const round = played.slice(-(before % 3 || 3));
      if (round.length < 3) expect(order.next()).toBe(next);
      else expect(some).not.toContain(order.next()?.id);
      // No round is over before the new ones have played.
      expect([...round, ...go(order, TRACKS.length - round.length)].sort()).toEqual(TRACKS);
    }
  }
});

test('after going back, tracks that come wait until it is forward again where it was', () => {
  for (const seed of SEEDS) {
    const order = orderOf(['a', 'b', 'c'], seed);
    const played = go(order, 3);
    order.next();
    order.back();
    order.back();
    order.tracks = TRACKS;
    expect(go(order, 2)).toEqual(played.slice(1));
    expect(go(order, 2).sort()).toEqual(['d', 'e']);
  }
});

test('a track that is put in plays now, what was next still comes next, and going back leads to the one before', () => {
  const order = orderOf(TRACKS);
  const [first, second] = go(order, 2);
  const next = order.next();
  const other = TRACKS.find((id) => ![first, second, next?.id].includes(id)) ?? '';

  order.put(other);
  expect(order.current?.id).toBe(other);
  expect(order.next()).toBe(next);
  order.back();
  expect(order.current?.id).toBe(second);
  expect(go(order, 2)).toEqual([other, next?.id]);
});

test('a track that is put in has played in this round, also when it was the next one or came later', () => {
  for (const seed of SEEDS) {
    for (const other of TRACKS) {
      for (let back = 0; back <= 2; back++) {
        const order = orderOf(TRACKS, seed);
        const played = go(order, 3);
        order.next();
        for (let i = 0; i < back; i++) order.back();
        const again = order.next()?.id === other && back > 0 ? back - 1 : back;
        order.put(other);
        const chosen = go(order, again + 2 * TRACKS.length).slice(again); // first come those it went back from
        // Those of this round that are left, and then a whole round without a repeat.
        const left = TRACKS.filter((id) => ![...played, other].includes(id));
        const which = `seed ${String(seed)}, ${other}, ${String(back)} back`;
        expect(chosen.slice(0, left.length).sort(), which).toEqual(left);
        expect(chosen.slice(left.length, left.length + TRACKS.length).sort(), which).toEqual(
          TRACKS,
        );
      }
    }
  }
});

test('the next one that is put in is not played twice', () => {
  const order = orderOf(TRACKS);
  order.forward();
  const next = order.next();
  order.put(next?.id ?? '');
  expect(order.current).toBe(next);
  expect(order.next()?.id).not.toBe(next?.id);
});

test('the current one that is put in begins a new turn in its own place', () => {
  const order = orderOf(TRACKS);
  const [first, second] = go(order, 2);
  const { current } = order;
  const next = order.next();
  order.put(second ?? '');
  expect(order.current).toEqual(current);
  expect(order.current).not.toBe(current);
  expect(order.next()).toBe(next);
  order.back();
  expect(order.current?.id).toBe(first);
});

test('a track that is not among the tracks is put in too, once', () => {
  const order = orderOf(['a', 'b']);
  order.forward();
  order.put('other');
  expect(order.current?.id).toBe('other');
  expect(go(order, 10)).not.toContain('other');

  const empty = orderOf([]);
  empty.forward();
  empty.put('other');
  expect(empty.current?.id).toBe('other');
  expect(empty.hasPrevious).toBe(false);
  expect(empty.next()).toBeUndefined();
  empty.forward();
  expect(empty.current).toBeUndefined();
});
