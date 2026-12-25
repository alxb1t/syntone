import type { Session, SessionStep, SessionTrack } from '../session/api';
import { clock, timeOfDay, tracks } from '../session/words';
import { LENGTH_MADE_IN_A_MINUTE } from './estimate';

export interface ShownStep {
  name: SessionStep['name'];
  words: string;
  /** `cut short`: the session ended in it, and nothing had failed. `left out`: it ended before it. */
  state: 'done' | 'now' | 'to come' | 'failed' | 'cut short' | 'left out';
  /** How long it took so far, or what else there is to say of it. */
  beside: string;
}

const ORDER: SessionStep['name'][] = [
  'waiting',
  'starting',
  'loading',
  'making',
  'copying',
  'releasing',
];

/** The step in which the session ended, when that was before its batch was made. */
export function brokeOff({ ending, steps, tracks }: Session): SessionStep | undefined {
  if (ending === null || ending === 'done') return undefined;
  const last = steps.findLast(({ name }) => name !== 'releasing');
  const track = tracks.find(({ number }) => number === last?.track);
  return track?.state === 'made' || track?.state === 'measuring' ? undefined : last;
}

/**
 * The six steps on the page. The server has a making and a copying for each track; here they are one of each, and while
 * there are tracks to make it is still making them.
 */
export function stepsShown(session: Session): ShownStep[] {
  const count = session.tracks.length;
  const last = session.steps.find((step) => step.ended === null);
  const more = last?.name === 'copying' && !session.ending && (last.track ?? 0) < count;
  const now = more ? 'making' : last?.name;
  const current = now ? ORDER.indexOf(now) : ORDER.length;
  const broken = brokeOff(session);

  return ORDER.map((name, index) => {
    const stretches = session.steps.filter((step) => step.name === name);
    const seconds = stretches.reduce(
      (sum, { started, ended }) => sum + (ended ?? session.clock) - started,
      0,
    );
    const ofTrack = (number: number | null | undefined) =>
      `${name} track ${String(number)} of ${String(count)}`;

    if (name === broken?.name) {
      const words = broken.track === null ? WORDS[name] : ofTrack(broken.track);
      return session.ending === 'failed'
        ? { name, words, state: 'failed', beside: 'failed' }
        : { name, words, state: 'cut short', beside: clock(seconds) };
    }
    if (index === current) {
      const words = { ...WORDS, making: ofTrack(last?.track), releasing: 'releasing the GPU' };
      return { name, words: words[name], state: 'now', beside: clock(seconds) };
    }
    if (index > current || stretches.length === 0) {
      const words = { ...WORDS, making: `making ${tracks(count)}` };
      return {
        name,
        words: words[name],
        state: index > current ? 'to come' : 'left out',
        beside: '',
      };
    }
    if (name === 'releasing') {
      const words = session.ending === 'done' ? WORDS.releasing : 'GPU released';
      return { name, words, state: 'done', beside: timeOfDay(session.released_at) };
    }
    const words = {
      ...WORDS,
      making: `making ${tracks(stretches.length)}`,
      copying: `copying ${tracks(stretches.length)}`,
    };
    return { name, words: words[name], state: 'done', beside: clock(seconds) };
  });
}

export const WORDS = {
  waiting: 'waiting for a GPU',
  starting: 'starting',
  loading: 'loading the models',
  making: 'making',
  copying: 'copying',
  releasing: 'done, GPU released',
};

/**
 * How much of the track that is being made is made, by the time that it takes as a rule: a GPU tells nothing of it.
 * Never all of it, as it is not there yet.
 */
export function progress({ steps, tracks, clock }: Session): number | null {
  const step = steps.find(({ ended }) => ended === null);
  const track = tracks.find(({ number }) => number === step?.track);
  if (step?.name !== 'making' || !track) return null;
  const minutes = (clock - step.started) / 60;
  return Math.min(0.95, (minutes * LENGTH_MADE_IN_A_MINUTE) / track.length);
}

/** One that was made has its name for as long as it is not deleted. */
export const wasDeleted = ({ state, name }: SessionTrack) => state === 'made' && name === null;
