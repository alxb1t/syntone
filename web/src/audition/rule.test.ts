import { expect, test } from 'vitest';

import {
  type Audition,
  cardBefore,
  currentOf,
  goTo,
  heardOf,
  judge,
  nextNew,
  NOTHING_YET,
  startOf,
  takeBack,
  toNextNew,
  type Verdict,
  withoutUndos,
  withTracks,
} from './rule';
import { track } from './fakeTracks';

/** With these tracks on the page. */
const on = (...tracks: ReturnType<typeof track>[]) => withTracks(NOTHING_YET, tracks);
const three = () => on(track('a'), track('b'), track('c'));
const verdicts = ({ tracks }: Audition) => tracks.map(({ verdict }) => verdict);

test('it begins with the first new track', () => {
  expect(on(track('a', 'kept'), track('b'), track('c')).current).toBe('b');
  expect(on(track('a', 'kept')).current).toBeUndefined();
  expect(on().current).toBeUndefined();
});

test('a verdict is on its card, and moves on to the next new track', () => {
  const audition = judge(on(track('a'), track('b', 'liked'), track('c')), 'kept');

  expect(verdicts(audition)).toEqual(['kept', 'liked', 'new']);
  expect(audition.current).toBe('c');
  expect(heardOf(audition)).toBe(2);
});

test('from the last track it goes on with the first new one', () => {
  const audition = judge(goTo(three(), 'c'), 'liked');

  expect(audition.current).toBe('a');
  expect(judge(audition, 'liked').current).toBe('b');
});

test('after the last verdict there is no current track, and a verdict is on none', () => {
  const audition = judge(on(track('a')), 'not for me');

  expect(currentOf(audition)).toBeUndefined();
  expect(judge(audition, 'liked')).toBe(audition);
});

test('undo takes back each verdict in turn, the last first, and goes to its track', () => {
  let audition = three();
  for (const verdict of ['liked', 'kept', 'not for me'] as const)
    audition = judge(audition, verdict);
  expect(verdicts(audition)).toEqual(['liked', 'kept', 'not for me']);

  const seen: [Verdict[], string | undefined][] = [];
  for (let time = 0; time < 4; time++) {
    audition = takeBack(audition);
    seen.push([verdicts(audition), audition.current]);
  }

  expect(seen).toEqual([
    [['liked', 'kept', 'new'], 'c'],
    [['liked', 'new', 'new'], 'b'],
    [['new', 'new', 'new'], 'a'],
    [['new', 'new', 'new'], 'a'], // there is nothing more to take back
  ]);
});

test('a track that was judged again goes back to its verdict from before', () => {
  let audition = judge(goTo(on(track('a', 'liked'), track('b')), 'a'), 'not for me');
  expect(audition.current).toBe('b');

  audition = takeBack(audition);

  expect(verdicts(audition)).toEqual(['liked', 'new']);
  expect(audition.current).toBe('a');
});

test('the next new one comes after this one, and is this one when no other is new', () => {
  const audition = on(track('a'), track('b', 'kept'), track('c'));

  expect(toNextNew(audition).current).toBe('c');
  expect(toNextNew(toNextNew(audition)).current).toBe('a');
  expect(toNextNew(on(track('a'), track('b', 'kept'))).current).toBe('a');
  expect(toNextNew(goTo(on(track('a', 'kept')), 'a')).current).toBe('a');
});

test('the next new one is asked for without those that cannot be played', () => {
  expect(nextNew(three(), new Set(['b']))).toBe('c');
  expect(nextNew(three(), new Set(['b', 'c']))).toBe('a');
  expect(nextNew(three(), new Set(['a', 'b', 'c']))).toBeUndefined();
});

test('the card before is the one beside it, judged or not, and the first has none', () => {
  const audition = on(track('a', 'kept'), track('b'), track('c'));

  expect(cardBefore(goTo(audition, 'c'))).toBe('b');
  expect(cardBefore(audition)).toBe('a');
  expect(cardBefore(goTo(audition, 'a'))).toBeUndefined();
  expect(cardBefore(on(track('a', 'kept')))).toBeUndefined();
});

test('a track starts past its intro, and a short one at its start', () => {
  expect(startOf({ ...track('a'), length: 90 })).toBe(45);
  expect(startOf({ ...track('a'), length: 89.9 })).toBe(0);
});

test('a card that is not there is not gone to', () => {
  expect(goTo(three(), 'z').current).toBe('a');
});

test('when the tracks are read again the current one stays, and else it is the first new one', () => {
  const audition = goTo(three(), 'b');

  expect(withTracks(audition, [track('0'), track('b', 'liked')]).current).toBe('b');
  expect(withTracks(audition, [track('0', 'kept'), track('c')]).current).toBe('c');
  expect(withTracks(judge(on(track('a')), 'kept'), [track('a', 'kept'), track('d')]).current).toBe(
    'd',
  );
});

test('undo brings a track back that is on the page no more, at its place', () => {
  const judged = judge(goTo(three(), 'b'), 'kept');
  const later = withTracks({ ...judged, tracks: [] }, [track('a'), track('c')]);

  const audition = takeBack(later);

  expect(audition.tracks).toEqual([track('a'), track('b'), track('c')]);
  expect(audition.current).toBe('b');
});

test.each([
  [
    'by when it was made, whatever its id says',
    { ...track('20261025-021500-classical-1'), made_at: '2026-10-25T01:15:00Z' },
    { ...track('20261025-025900-electronic-1'), made_at: '2026-10-25T00:59:00Z' },
    { ...track('20261025-021500-electronic-1'), made_at: '2026-10-25T01:16:00Z' },
  ],
  [
    'by its place in the batch, when two were made in one second',
    { ...track('20261225-141907-electronic-10'), place: 10 },
    { ...track('20261225-141907-electronic-9'), place: 9 },
    { ...track('20261225-141907-cinematic-11'), place: 11 },
  ],
])('undo puts a track back where the server has it: %s', (_, one, before, after) => {
  const judged = judge(on(one), 'kept');

  const audition = takeBack(withTracks(judged, [before, after]));

  expect(audition.tracks).toEqual([before, one, after]);
});

test('of a track whose verdicts cannot be taken back any more, Undo goes on to the others', () => {
  let audition = judge(judge(three(), 'liked'), 'kept');
  audition = judge(goTo(audition, 'a'), 'kept');

  audition = takeBack(withoutUndos(audition, 'a'));

  expect(verdicts(audition)).toEqual(['kept', 'new', 'new']);
  expect(audition.current).toBe('b');
  expect(audition.given).toEqual([]);
});
