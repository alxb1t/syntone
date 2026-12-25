import { useState } from 'react';
import { useNavigate } from 'react-router';

import { getPresets, leaveSummary, type Session, whyNot } from '../session/api';
import { useSession } from '../session/useSession';
import { dollars, timeOfDay, tracks } from '../session/words';
import { Ask } from './Ask';
import { type Choice, NOTHING_CHOSEN, useChoice } from './choice';
import { Fact } from './Fact';
import styles from './Make.module.css';
import { missingFrom } from './missing';
import { brokeOff, WORDS } from './steps';

/** How the session ended, what of it is kept, and where to go on. It stays until one of its buttons leaves it. */
export function Summary({ session }: { session: Session }) {
  const { why, tracks: all } = session;
  const made = all.filter(({ state }) => state === 'made').length;
  const missing = all.length - made;
  const wrong = session.ending === 'failed' || why !== null;
  const { read } = useSession();
  const { change } = useChoice();
  const navigate = useNavigate();
  const [waits, setWaits] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);

  const press = (does: () => Promise<void>) => () => {
    setWaits(true);
    setTrouble(null);
    does()
      .catch((wrong: unknown) => {
        setTrouble(whyNot(wrong));
      })
      .finally(() => {
        setWaits(false);
      });
  };
  /** Leaves it, with this chosen for the next batch. */
  const leave = async (chosen: Partial<Choice>) => {
    await leaveSummary(session);
    change(() => chosen);
  };
  const openListen = press(async () => {
    await leave(missing ? {} : NONE);
    // This button is gone then, and the focus goes to where this is pressed as a rule.
    document.querySelector<HTMLElement>('nav a[href="/listen"]')?.focus();
    void navigate('/listen');
    await read();
  });
  const makeMore = press(async () => {
    await leave(NONE);
    await read();
  });
  const makeMissing = press(async () => {
    await leave(missingFrom(session, await getPresets()));
    await read();
  });

  return (
    <section
      aria-labelledby="summary"
      className={styles.notice}
      data-kind={wrong ? 'danger' : undefined}
    >
      <div role={wrong ? 'alert' : 'status'} className={styles.said}>
        <h2 id="summary">{titleOf(session, missing)}</h2>
        <dl>
          {why && <Fact name="What failed" value={why} />}
          <Fact
            name="Kept"
            value={
              made
                ? `${tracks(made)}, copied to the library and waiting for an audition.`
                : 'No track was finished.'
            }
          />
          <Fact name="GPU" value={gpuFact(session)} />
        </dl>
      </div>
      <div className={styles.buttons}>
        {made > 0 && (
          <Ask kind="primary" waits={waits} onClick={openListen}>
            Open Listen
          </Ask>
        )}
        {missing > 0 ? (
          <Ask kind="secondary" waits={waits} onClick={makeMissing}>
            {`Make the missing ${String(missing)}`}
          </Ask>
        ) : (
          <Ask kind="secondary" waits={waits} onClick={makeMore}>
            Make more
          </Ask>
        )}
      </div>
      {trouble && <p role="alert">The summary was not left. {trouble}</p>}
    </section>
  );
}

const NONE: Partial<Choice> = {
  counts: NOTHING_CHOSEN.counts,
  edits: NOTHING_CHOSEN.edits,
  own: NOTHING_CHOSEN.own,
};

const TITLES = {
  done: 'Done',
  stopped: 'Stopped',
  limit: 'The spend limit was reached',
  quit: 'Syntone was quit',
  'given up': 'Given up',
};

function titleOf(session: Session, missing: number): string {
  const ending = session.ending ?? 'done';
  if (ending === 'done' && missing) return `Done, but for ${tracks(missing)}`;
  if (ending !== 'failed') return TITLES[ending];
  const broken = brokeOff(session);
  if (!broken) return 'Failed';
  return broken.track === null
    ? `Failed while ${WORDS[broken.name]}`
    : `Failed on track ${String(broken.track)} of ${String(session.tracks.length)}`;
}

function gpuFact({ price, cost, released_at }: Session): string {
  if (price === null) return 'None was rented. Nothing was charged.';
  return `Released at ${timeOfDay(released_at)}. Final cost ${dollars(cost)}.`;
}
