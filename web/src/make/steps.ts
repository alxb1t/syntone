import type { Session, SessionStep } from '../session/api';
import { tracks } from '../session/words';

export interface ShownStep {
  name: SessionStep['name'];
  words: string;
  state: 'done' | 'now' | 'to come';
  /** How long it took so far; nothing while it is to come. */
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
    releasing: 'done, GPU released',
  };
  return ORDER.map((name, index) => ({
    name,
    words: words[name],
    state: index < current ? 'done' : index === current ? 'now' : 'to come',
    seconds:
      index > current
        ? null
        : session.steps
            .filter((step) => step.name === name)
            .reduce((sum, { started, ended }) => sum + (ended ?? session.clock) - started, 0),
  }));
}
