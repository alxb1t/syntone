import { expect, test } from 'vitest';

import vector from '../../../docs/order.test-vector.json';
import { Order, type Turn } from './order';

/** One thing that is done to the order, and how it is then: docs/player.md. */
interface Step {
  do: 'tracks' | 'forward' | 'next' | 'back' | 'put' | 'remove' | 'putBack' | 'passOver' | 'forget';
  track?: string;
  tracks?: string[];
  cannot?: string[];
  chance?: [place: number, of: number][];
  next?: string | null;
  current: string | null;
  hasPrevious: boolean;
}

test.each(vector.cases as { name: string; steps: Step[] }[])('$name', ({ steps }) => {
  let chance: [place: number, of: number][] = [];
  const order = new Order((count) => {
    const [place, of] = chance.shift() ?? expect.unreachable('chance is asked once too often');
    expect(count, 'so many to choose from').toBe(of);
    return place;
  });
  const turns = new Map<string, Turn>();
  /** `b2` is the same turn wherever it stands, and no other is. */
  const expectTurn = (turn: Turn | undefined, name: string | null, at: string) => {
    expect(turn?.id, at).toBe(name?.[0]);
    if (!turn || !name) return;
    if (!turns.has(name)) expect([...turns.values()], at).not.toContain(turn);
    turns.set(name, turns.get(name) ?? turn);
    expect(turns.get(name), at).toBe(turn);
  };

  for (const [i, step] of steps.entries()) {
    const at = `step ${String(i + 1)}, ${step.do}`;
    const { track = '', tracks = [], cannot = [], next = null } = step;
    chance = [...(step.chance ?? [])];
    const { hasPrevious } = order;
    if (!order.current && order.tracks.length > 0) expect(step.do, at).toBe('forward');
    switch (step.do) {
      case 'tracks':
        order.tracks = tracks;
        break;
      case 'next':
        expectTurn(order.next(new Set(cannot)), next, at);
        break;
      case 'passOver':
        order.passOver(new Set(cannot));
        break;
      case 'back':
        expect(order.back(), at).toBe(hasPrevious);
        break;
      case 'forward':
      case 'forget':
        order[step.do]();
        break;
      default:
        order[step.do](track);
    }
    expect(chance, at).toEqual([]);
    expectTurn(order.current, step.current, at);
    expect(order.hasPrevious, at).toBe(step.hasPrevious);
  }
});

// What holds whatever chance gives.

const TRACKS = ['a', 'b', 'c', 'd', 'e'];

/** Chance that comes out the same in every run. */
function chance(seed: number) {
  let state = seed;
  return (of: number) => {
    state = (state * 16_807) % 2_147_483_647;
    return Math.floor((state / 2_147_483_647) * of);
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

test('a track that is removed and put back at once has never been away, whichever it is and wherever it stands', () => {
  for (const seed of SEEDS) {
    for (const id of TRACKS) {
      for (let back = 0; back <= 2; back++) {
        const order = orderOf(TRACKS, seed);
        const played = go(order, 8);
        for (let i = 0; i < back; i++) order.back();
        const isCurrent = order.current?.id === id;
        order.remove(id);
        const now = order.current;
        order.putBack(id);
        order.tracks = TRACKS;
        expect(order.current).toBe(now); // what plays plays on

        const before = [];
        while (order.back()) before.push(order.current?.id);
        const place = played.length - back - (isCurrent ? 0 : 1);
        const which = `seed ${String(seed)}, ${id}, ${String(back)} back`;
        expect(before.reverse(), which).toEqual(played.slice(0, place));
      }
    }
  }
});
