import type { Session, SessionStep } from '../session/api';
import { tracks } from '../session/words';

export interface ShownStep {
  name: SessionStep['name'];
  words: string;
  /** `left out`: the session ended before it. */
  state: 'done' | 'now' | 'to come' | 'left out';
  /** How long it took so far; nothing when it did not begin. */
  seconds: number | null;
}

const ORDER: SessionStep['name'][] = [
  'waiting',
  'starting',
  'loading',
  'making',
  'copying',
  'releasing',
];

/**
 * The six steps on the page. The server has a making and a copying for each track; here they are one of each, and while
 * there are tracks to make it is still making them.
 */
export function stepsShown(session: Session): ShownStep[] {
  const count = session.tracks.length;
  const last = session.steps.find((step) => step.ended === null);
  const more = last?.name === 'copying' && (last.track ?? 0) < count;
  const now = more ? 'making' : last?.name;
  const current = now ? ORDER.indexOf(now) : ORDER.length;

  const words = {
    waiting: 'waiting for a GPU',
    starting: 'starting',
    loading: 'loading the models',
    making:
      now === 'making'
        ? `making track ${String(last?.track)} of ${String(count)}`
        : `making ${tracks(count)}`,
    copying: 'copying',
    releasing: now === 'releasing' ? 'releasing the GPU' : 'done, GPU released',
  };
  return ORDER.map((name, index) => {
    const stretches = session.steps.filter((step) => step.name === name);
    const past = stretches.length ? 'done' : 'left out';
    const state = index < current ? past : index === current ? 'now' : 'to come';
    const seconds = stretches.reduce(
      (sum, { started, ended }) => sum + (ended ?? session.clock) - started,
      0,
    );
    return {
      name,
      words: words[name],
      state,
      seconds: state === 'done' || state === 'now' ? seconds : null,
    };
  });
}
