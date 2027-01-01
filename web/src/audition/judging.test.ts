import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Verdict } from './rule';
import { track } from './fakeTracks';
import type { Guest } from '../player/guest';
import { Refused } from '../session/api';
import { Judging } from './judging';

const pass = (time = 0) => vi.advanceTimersByTimeAsync(time);

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockReturnValue();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A server with three new tracks, whose saves end when the test says so. The page is open. */
async function open() {
  const has = new Map<string, Verdict>([
    ['a', 'new'],
    ['b', 'new'],
    ['c', 'new'],
  ]);
  const server = { has, wrong: undefined as Error | undefined, asked: [] as string[][] };
  /** With an Undo is the verdict that it takes back. */
  const sent: [string, Verdict, Verdict?][] = [];
  const ends: ((ok?: boolean, wrong?: Error) => Promise<void>)[] = [];
  const onPressed = vi.fn();
  const onSaved = vi.fn();
  const sound = new FakeSound();
  const judging = new Judging(
    {
      read: (shown) => {
        server.asked.push(shown);
        if (server.wrong) return Promise.reject(server.wrong);
        const tracks = [...has].map(([id, verdict]) => track(id, verdict));
        return Promise.resolve({
          tracks: tracks.filter(({ id, verdict }) => verdict === 'new' || shown.includes(id)),
          session: null,
        });
      },
      save: (id, verdict, inPlaceOf) =>
        new Promise((resolve, reject) => {
          sent.push(inPlaceOf ? [id, verdict, inPlaceOf] : [id, verdict]);
          ends.push(async (ok = true, wrong = new Error('no server')) => {
            const stands = has.get(id) ?? 'new';
            const then = inPlaceOf && stands !== inPlaceOf ? stands : verdict;
            if (ok) {
              has.set(id, then);
              resolve(then);
            } else reject(wrong);
            await pass();
          });
        }),
    },
    onPressed,
    onSaved,
    sound,
  );
  judging.open();
  await pass();
  return { judging, server, sent, ends, onPressed, onSaved, sound };
}

/** In the place of the player: it says what would be heard. */
class FakeSound {
  /** Undefined while the music plays. */
  guest: Guest | undefined;
  playing = false;
  removed: readonly string[] = [];
  /** So many times the music went on. */
  ends = 0;
  /** The last time that was by a press. */
  byPress = false;

  readonly audition = (guest: Guest, change: () => void) => {
    this.guest = guest;
    change();
    this.playing = true;
  };
  readonly changeAudition = (change: () => void) => {
    change();
  };
  readonly endAudition = (removed: readonly string[], byPress: boolean) => {
    this.removed = removed;
    if (!this.guest) return;
    this.guest = undefined;
    this.byPress = byPress;
    this.ends++;
  };

  readonly putBack = (id: string) => {
    this.removed = this.removed.filter((other) => other !== id);
  };

  /** The track, and the place where it starts. */
  get heard() {
    const { current } = this.guest ?? {};
    return current && [current.id, current.from];
  }
}

/** What the cards say, and which is the current one. */
function shown(judging: Judging) {
  const { tracks, current } = judging.getState().audition;
  return [...tracks.map(({ id, verdict }) => `${id} ${verdict}`), current];
}

test('the page has nothing until the server has answered', async () => {
  const { judging } = await open();
  expect(judging.getState().isThere).toBe(true);
  expect(shown(judging)).toEqual(['a new', 'b new', 'c new', 'a']);

  judging.close();
  judging.open();
  expect(judging.getState().isThere).toBe(false);
  await pass();
  expect(judging.getState().isThere).toBe(true);
});

test('nothing sounds before a press; then the current track does, past its intro', async () => {
  const { judging, sound } = await open();
  judging.readAgain();
  await pass();
  expect(sound.heard).toBeUndefined();
  judging.hear();
  expect(sound.heard).toEqual(['a', 45]);
});

test.each<[string, (judging: Judging) => void, string]>([
  [
    'a verdict',
    ({ judge }) => {
      judge('liked');
    },
    'b',
  ],
  [
    'Next new',
    ({ toNextNew }) => {
      toNextNew();
    },
    'b',
  ],
  [
    'a card',
    ({ goTo }) => {
      goTo('c');
    },
    'c',
  ],
  [
    'the card of the current track',
    ({ goTo }) => {
      goTo('a');
    },
    'a',
  ],
])('%s begins the audition', async (_, press, id) => {
  const { judging, sound } = await open();
  press(judging);
  expect(sound.heard).toEqual([id, 45]);
  expect(shown(judging).at(-1)).toBe(id);
});

test('undo goes to its track, and the card before is gone to as well', async () => {
  const { judging, sound } = await open();
  judging.judge('liked');
  judging.judge('kept');
  judging.takeBack();
  expect(sound.heard).toEqual(['b', 45]);
  judging.toCardBefore();
  expect(sound.heard).toEqual(['a', 45]);
  const { current } = sound.guest ?? {};
  judging.toCardBefore(); // there is none
  expect(sound.guest?.current).toBe(current);
});

test('what is pressed on the last new track: a verdict lets the music go on, undo takes it up again', async () => {
  const { judging, sound } = await open();
  for (const verdict of ['not for me', 'liked'] as const) judging.judge(verdict);
  const { current } = sound.guest ?? {};
  judging.toNextNew(); // it is the only one
  expect(sound.guest?.current).toBe(current);

  judging.judge('not for me');
  expect(sound.heard).toBeUndefined();
  expect(sound.removed).toEqual(['a', 'c']);
  expect(sound.byPress).toBe(true);
  expect(shown(judging).at(-1)).toBeUndefined();
  judging.hear();
  judging.toNextNew();
  judging.toCardBefore();
  judging.seek(10);
  expect(sound.heard).toBeUndefined();

  judging.takeBack();
  expect(sound.heard).toEqual(['c', 45]);
  expect(sound.ends).toBe(1);
});

test('with one new track Next new begins with it', async () => {
  const { judging, server, sound } = await open();
  server.has.set('b', 'kept').set('c', 'kept');
  judging.readAgain();
  await pass();
  judging.toNextNew();
  expect(sound.heard).toEqual(['a', 45]);
});

test('sought before the first press, the track starts there; the next one does not', async () => {
  const { judging, sound } = await open();
  expect(judging.getState().from).toBe(45);
  judging.seek(130);
  expect(judging.getState().from).toBe(130);
  expect(sound.heard).toBeUndefined();
  judging.hear();
  expect(sound.heard).toEqual(['a', 130]);
  judging.toNextNew();
  expect(sound.heard).toEqual(['b', 45]);
  expect(judging.getState().from).toBe(45);
});

test('when the sound goes on by itself, the page goes with it', async () => {
  const { judging, sound } = await open();
  judging.hear();
  sound.guest?.forward();
  expect(shown(judging)).toEqual(['a new', 'b new', 'c new', 'b']);
  expect(sound.heard).toEqual(['b', 45]);
  sound.guest?.toPrevious();
  expect(shown(judging).at(-1)).toBe('a');
  sound.guest?.toNext();
  expect(shown(judging).at(-1)).toBe('b');
});

test('a verdict is on the track that was seen, also when the next one starts at that moment', async () => {
  const { judging, sent, sound } = await open();
  judging.hear();
  const { audition } = sound;
  Object.assign(sound, {
    audition: (guest: Guest, change: () => void) => {
      guest.forward(); // as the player does then
      audition(guest, change);
    },
  });
  judging.judge('kept');
  expect(sent).toEqual([['a', 'kept']]);
  expect(shown(judging)).toEqual(['a kept', 'b new', 'c new', 'b']);
});

test('news from the server does not touch the track that sounds, unless it is there no more', async () => {
  const { judging, server, sound } = await open();
  judging.hear();
  const { current } = sound.guest ?? {};
  server.has.set('a', 'kept').set('d', 'new');
  judging.readAgain();
  await pass();
  expect(sound.guest?.current).toBe(current);
  server.has.delete('a');
  judging.readAgain();
  await pass();
  expect(sound.heard).toEqual(['b', 45]);

  server.has.clear();
  judging.readAgain();
  await pass();
  expect(sound.heard).toBeUndefined();
  expect(sound.ends).toBe(1);
  expect(sound.byPress).toBe(false);
});

test('when the page is left the music goes on, without the tracks that are not for me', async () => {
  const { judging, sound } = await open();
  judging.judge('not for me');
  judging.judge('kept');
  judging.close();
  expect(sound.heard).toBeUndefined();
  expect(sound.removed).toEqual(['a']);
  expect(sound.byPress).toBe(false);

  judging.open();
  await pass();
  expect(sound.heard).toBeUndefined();
  judging.close();
  expect(sound.ends).toBe(1);
});

test('a verdict is on screen at once, and the player hears of the press, and once it is saved', async () => {
  const { judging, sent, ends, onPressed, onSaved } = await open();

  judging.judge('liked');
  expect(shown(judging)).toEqual(['a liked', 'b new', 'c new', 'b']);
  expect(sent).toEqual([['a', 'liked']]);
  expect(onPressed).toHaveBeenCalledExactlyOnceWith('a');
  expect(onSaved).not.toHaveBeenCalled();

  await ends[0]?.();
  expect(onPressed).toHaveBeenCalledOnce();
  expect(onSaved).toHaveBeenCalledOnce();
  expect(shown(judging)).toEqual(['a liked', 'b new', 'c new', 'b']);

  judging.judge('kept');
  await ends[1]?.(false);
  expect(onSaved).toHaveBeenCalledTimes(2); // it may have been

  judging.takeBack();
  expect(onPressed.mock.calls).toEqual([['a'], ['b'], ['a']]);
});

test('saves go one after another, in the order of the presses', async () => {
  const { judging, server, sent, ends } = await open();
  judging.judge('not for me');
  judging.judge('kept');
  judging.takeBack();
  judging.takeBack();

  for (let time = 0; time < 4; time++) {
    expect(sent).toHaveLength(time + 1);
    await ends[time]?.();
  }

  expect(sent).toEqual([
    ['a', 'not for me'],
    ['b', 'kept'],
    ['b', 'new', 'kept'],
    ['a', 'new', 'not for me'],
  ]);
  expect([...server.has.values()]).toEqual(['new', 'new', 'new']);
  expect(shown(judging)).toEqual(['a new', 'b new', 'c new', 'a']);
});

test('a verdict that cannot be saved is said, and the card shows what the server has', async () => {
  const { judging, ends } = await open();
  judging.judge('liked');
  judging.judge('kept');
  await ends[0]?.(false);
  await ends[1]?.();

  expect(shown(judging)).toEqual(['a new', 'b kept', 'c new', 'c']);
  expect(judging.getState().trouble).toBe(
    'The verdict on a was not saved. Syntone did not answer.',
  );

  judging.takeBack(); // not that of a, which it never had
  await ends[2]?.();
  expect(shown(judging)).toEqual(['a new', 'b new', 'c new', 'b']);
  expect(judging.getState().trouble).toBeDefined();
  judging.takeBack();
  expect(shown(judging)).toEqual(['a new', 'b new', 'c new', 'b']);

  judging.goTo('a');
  judging.judge('liked');
  await ends[3]?.();
  expect(judging.getState().trouble).toBeUndefined();
});

test('of the tracks that were not for me the music gets back the one whose verdict was refused', async () => {
  const { judging, ends, sound } = await open();
  for (let time = 0; time < 3; time++) judging.judge('not for me');
  expect(sound.removed).toEqual(['a', 'b', 'c']);
  await ends[0]?.(false);
  await ends[1]?.();
  await ends[2]?.();
  expect(sound.removed).toEqual(['b', 'c']);

  judging.takeBack();
  await ends[3]?.(false); // c is still not for me
  expect(sound.removed).toEqual(['b', 'c']);
});

const DELETED = new Refused('Not Found', 404);

test('a track that was deleted since is said to be, and Undo goes on to the verdict before', async () => {
  const { judging, server, ends, sound } = await open();
  judging.judge('kept');
  await ends[0]?.();
  judging.judge('not for me');
  await ends[1]?.();
  judging.close();
  server.has.delete('b'); // in Library
  judging.open();
  await pass();
  expect(shown(judging)).toEqual(['c new', 'c']);

  judging.takeBack();
  await ends[2]?.(false, DELETED);
  expect(judging.getState().trouble).toBe('b was deleted.');
  expect(shown(judging)).toEqual(['c new', 'c']);
  expect(sound.heard).toEqual(['c', 45]);

  judging.takeBack();
  await ends[3]?.();
  expect(shown(judging)).toEqual(['a new', 'c new', 'a']);
  expect(judging.getState().trouble).toBeUndefined();
  expect(judging.getState().audition.given).toEqual([]);
});

test('a verdict on a track that was deleted elsewhere takes its card away, and is not to be taken back', async () => {
  const { judging, server, ends } = await open();
  server.has.delete('a');
  judging.judge('kept');
  judging.judge('kept');
  await ends[0]?.(false, DELETED);
  expect(judging.getState().trouble).toBe('a was deleted.');
  expect(shown(judging)).toEqual(['b kept', 'c new', 'c']);
  expect(judging.getState().audition.given.map(({ track }) => track.id)).toEqual(['b']);

  await ends[1]?.(); // pressed before anyone could have read it
  expect(judging.getState().trouble).toBe('a was deleted.');
  judging.judge('liked');
  expect(judging.getState().trouble).toBeUndefined();
});

test('the card of a track that was deleted goes when the server is asked again', async () => {
  const { judging, server } = await open();
  server.has.delete('a');
  judging.readAgain();
  await pass();
  expect(shown(judging)).toEqual(['b new', 'c new', 'b']);
});

test('an undo that cannot be saved can be made again', async () => {
  const { judging, ends } = await open();
  judging.judge('not for me');
  await ends[0]?.();
  judging.takeBack();
  await ends[1]?.(false);
  expect(shown(judging)).toEqual(['a not for me', 'b new', 'c new', 'a']);
  expect(judging.getState().trouble).toContain('a was not saved');

  judging.takeBack();
  await ends[2]?.();
  expect(shown(judging)).toEqual(['a new', 'b new', 'c new', 'a']);
  expect(judging.getState().trouble).toBeUndefined();
});

test('undos that cannot be saved go back to where they were among the verdicts', async () => {
  const { judging, ends } = await open();
  judging.judge('liked');
  judging.judge('kept');
  await ends[0]?.();
  await ends[1]?.();
  judging.takeBack();
  judging.takeBack();
  judging.goTo('c');
  judging.judge('not for me');
  await ends[2]?.(false);
  await ends[3]?.(false);
  await ends[4]?.();

  expect(judging.getState().audition.given.map(({ track }) => track.id)).toEqual(['a', 'b', 'c']);
  judging.takeBack();
  expect(shown(judging)).toEqual(['a liked', 'b kept', 'c new', 'c']);
});

test('when both the verdict and its undo cannot be saved, nothing is left to take back', async () => {
  const { judging, ends } = await open();
  judging.judge('liked');
  judging.takeBack();
  await ends[0]?.(false);
  await ends[1]?.(false);

  expect(shown(judging)).toEqual(['a new', 'b new', 'c new', 'a']);
  expect(judging.getState().audition.given).toEqual([]);
});

test.each([
  ['new', 'liked', 'liked'],
  ['new', 'not for me', 'marked not for me'],
  ['liked', 'new', 'made new again'],
] as const)(
  'Undo of a verdict on a %s track leaves it as it is when it was given another one since: %s',
  async (before, since, words) => {
    const { judging, server, sent, ends } = await open();
    server.has.set('a', before);
    judging.readAgain();
    await pass();
    judging.goTo('a');
    judging.judge('kept');
    await ends[0]?.();
    server.has.set('a', since); // in the Mac app, or on another page

    judging.takeBack();
    await ends[1]?.();

    expect(sent.at(-1)).toEqual(['a', before, 'kept']);
    expect(server.has.get('a')).toBe(since);
    expect(shown(judging)).toEqual([`a ${since}`, 'b new', 'c new', 'a']);
    expect(judging.getState().trouble).toBe(
      `a was ${words} since, so nothing was taken back. That Undo is used up.`,
    );
    expect(judging.getState().audition.given).toEqual([]);

    judging.toNextNew();
    judging.judge('liked');
    expect(judging.getState().trouble).toBeUndefined();
  },
);

test('Undo that finds the verdict it goes back to has nothing to say', async () => {
  const { judging, server, ends } = await open();
  judging.judge('kept');
  await ends[0]?.();
  server.has.set('a', 'new');
  judging.takeBack();
  await ends[1]?.();
  expect(shown(judging)).toEqual(['a new', 'b new', 'c new', 'a']);
  expect(judging.getState().trouble).toBeUndefined();
});

test('Undo of a verdict that was not saved is no word about another one since', async () => {
  const { judging, sent, ends } = await open();
  judging.judge('kept');
  judging.goTo('a');
  judging.judge('liked');
  judging.takeBack();
  await ends[0]?.(false);
  await ends[1]?.(false);
  await ends[2]?.();

  expect(sent.at(-1)).toEqual(['a', 'kept', 'liked']); // it may have come there after all
  expect(shown(judging)).toEqual(['a new', 'b new', 'c new', 'a']);
  expect(judging.getState().trouble).toBe(
    'The verdict on a was not saved. Syntone did not answer.',
  );
});

test('Undos that wait when the browser leaves go as one, in place of the newest verdict', async () => {
  const { judging, server, sent, ends } = await open();
  judging.judge('kept');
  await ends[0]?.();
  judging.goTo('a');
  judging.judge('liked');
  await ends[1]?.();
  judging.judge('kept'); // b
  for (let time = 0; time < 3; time++) judging.takeBack();
  judging.sendWaiting();
  expect(sent.slice(3)).toEqual([
    ['b', 'new', 'kept'],
    ['a', 'new', 'liked'],
  ]);

  for (let end = 2; end < ends.length; end++) await ends[end]?.();
  expect([...server.has.values()]).toEqual(['new', 'new', 'new']);
  expect(shown(judging)).toEqual(['a new', 'b new', 'c new', 'a']);
  expect(judging.getState().trouble).toBeUndefined();
});

test('a verdict that waits when the browser leaves, and is not saved then either, is not to be taken back', async () => {
  const { judging, ends } = await open();
  judging.judge('kept');
  judging.judge('liked');
  judging.sendWaiting();
  await ends[0]?.();
  await ends[2]?.(false); // the page is there again, and sends what waits once more
  expect(shown(judging)).toEqual(['a kept', 'b new', 'c new', 'c']);
  expect(judging.getState().audition.given.map(({ track }) => track.id)).toEqual(['a']);
});

test('a verdict that was given elsewhere shows, and takes none away that waits here', async () => {
  const { judging, server, ends } = await open();
  judging.judge('liked');
  server.has.set('c', 'not for me');
  judging.readAgain();
  await pass();

  expect(shown(judging)).toEqual(['a liked', 'b new', 'c not for me', 'b']);
  await ends[0]?.();
  judging.takeBack();
  judging.takeBack(); // that of c is not one of this audition
  expect(shown(judging)).toEqual(['a new', 'b new', 'c not for me', 'a']);
});

test('an answer from before a save is not taken for the news', async () => {
  const { judging, server, ends } = await open();
  judging.judge('liked');
  judging.readAgain(); // its answer comes with a save in between
  const saved = ends[0]?.();
  await saved;

  expect(shown(judging)).toEqual(['a liked', 'b new', 'c new', 'b']);
  expect(server.asked.length).toBeGreaterThan(1);
});

test('judged tracks stay until the page is left; what can be taken back stays after that', async () => {
  const { judging, ends } = await open();
  judging.judge('liked');
  await ends[0]?.();
  judging.readAgain();
  await pass();
  expect(shown(judging)).toEqual(['a liked', 'b new', 'c new', 'b']);

  judging.close();
  judging.open();
  await pass();
  expect(shown(judging)).toEqual(['b new', 'c new', 'b']);

  judging.takeBack();
  await ends[1]?.();
  expect(shown(judging)).toEqual(['a new', 'b new', 'c new', 'a']);
});

test('undo before the first answer of a new visit stays at its track', async () => {
  const { judging, ends } = await open();
  judging.judge('liked');
  await ends[0]?.();
  judging.close();
  judging.open();
  judging.takeBack();
  expect(shown(judging)).toEqual(['a new', 'a']);

  await pass(); // the answer to a question from before the undo comes first
  expect(shown(judging)).toEqual(['a new', 'b new', 'c new', 'a']);
  await ends[1]?.();
  expect(shown(judging)).toEqual(['a new', 'b new', 'c new', 'a']);
});

test('when the browser leaves the app, what waits is sent at once: the last verdict of each track', async () => {
  const { judging, server, sent, ends } = await open();
  judging.sendWaiting();
  expect(sent).toEqual([]);
  judging.judge('not for me');
  judging.sendWaiting();
  expect(sent).toEqual([['a', 'not for me']]); // it is on its way already

  judging.judge('liked');
  judging.judge('kept');
  judging.takeBack();
  judging.takeBack();
  judging.sendWaiting();
  expect(sent.slice(1)).toEqual([
    ['c', 'new'],
    ['b', 'new'],
  ]);

  // The browser may come back to the page as it was: no verdict that was replaced is sent after the last.
  for (let end = 0; end < ends.length; end++) await ends[end]?.(end !== 1);
  expect(sent.slice(3)).toEqual([
    ['c', 'new'],
    ['b', 'new'],
  ]);
  expect([...server.has.values()]).toEqual(['not for me', 'new', 'new']);
  expect(judging.getState().trouble).toBeUndefined();
});

const GONE = 'The music folder /music is not there.';
test.each([
  ['is away', new Error('no server'), 'Syntone does not answer.'],
  ['cannot read its library', new Refused(GONE, 503), GONE],
])('while the server %s the page says so, and it is asked again', async (_, wrong, why) => {
  const { judging, server } = await open();
  server.wrong = wrong;
  judging.readAgain();
  await pass();
  expect(judging.getState().unread).toBe(why);
  expect(shown(judging)).toEqual(['a new', 'b new', 'c new', 'a']);

  server.wrong = undefined;
  server.has.set('a', 'kept');
  await pass(5000);
  expect(judging.getState().unread).toBeUndefined();
  expect(shown(judging)).toEqual(['a kept', 'b new', 'c new', 'a']);
});

test('an answer that comes once the page was left is not taken', async () => {
  const { judging } = await open();
  judging.readAgain();
  judging.close();
  await pass();
  expect(shown(judging)).toEqual([undefined]);
  expect(judging.getState().isThere).toBe(false);
});

test('a page that was left asks no more', async () => {
  const { judging, server } = await open();
  server.wrong = new Error('no server');
  judging.readAgain();
  await pass();
  judging.close();
  const { length } = server.asked;
  await pass(60_000);
  judging.readAgain();
  await pass();
  expect(server.asked).toHaveLength(length);
});
