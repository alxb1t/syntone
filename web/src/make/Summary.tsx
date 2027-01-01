import { startTransition, useEffect, useRef, useState } from 'react';
import { type NavigateOptions, useNavigate } from 'react-router';

import { Status } from '../parts';
import { getPresets, leaveSummary, type Session, whyNot } from '../session/api';
import { useSession } from '../session/useSession';
import { auditionOf, dollars, timeOfDay, tracks } from '../session/words';
import { Ask } from './Ask';
import { type Choice, NOTHING_CHOSEN, useChoice } from './choice';
import { Fact } from './Fact';
import styles from './Make.module.css';
import { isMissing, missingFrom } from './missing';
import { brokeOff, wasDeleted, WORDS } from './steps';

/**
 * Once the session is over: how it ended, what of it is kept, and where to go on. It stays until one of its buttons
 * leaves it. When all went well there is nothing to read: then the audition opens in its place, whose header says what
 * it cost.
 */
export function Summary({ session }: { session: Session }) {
  const { why, tracks: all } = session;
  const made = all.filter(({ state }) => state === 'made').length;
  const missing = all.filter(isMissing).length;
  const wrong = session.ending === 'failed' || why !== null;
  const waiting = all.filter(({ is_new }) => is_new).length;
  const [isShown, setShown] = useState<boolean>(); // not known before the session is over
  if (session.over && isShown === undefined) {
    // As it is when the page comes to it: a verdict that is taken back later on takes it from nobody.
    setShown(missing > 0 || wrong || waiting === 0);
  }
  const { news, tell } = useSession();
  const newTracks = news?.new_tracks ?? 0;
  const { change } = useChoice();
  const navigate = useNavigate();
  const [waits, setWaits] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);

  const press = (does: () => Promise<void>) => {
    setWaits(true);
    setTrouble(null);
    does()
      .catch((wrong: unknown) => {
        setTrouble(whyNot(wrong));
        setShown(true);
      })
      .finally(() => {
        setWaits(false);
      });
  };
  /** Leaves it for good, with what is missing chosen for the next batch. */
  const leave = async (goOn?: () => void) => {
    const chosen = missing ? missingFrom(session, await getPresets()) : NONE;
    const news = await leaveSummary(session);
    // All at once with the next page, else choosing would be seen before it.
    startTransition(() => {
      goOn?.();
      change(() => chosen);
      tell(news);
    });
  };
  const toAudition = (options?: NavigateOptions) =>
    leave(() => {
      if (isThere.current) void navigate('/make/audition', options);
    });

  const isThere = useRef(false); // another place may be opened before the server has answered
  useEffect(() => {
    isThere.current = true;
    return () => {
      isThere.current = false;
    };
  }, []);
  const isBegun = useRef(false);
  useEffect(() => {
    if (isShown !== false || isBegun.current) return;
    isBegun.current = true;
    // In the place of this page: Back leads to the one before it.
    press(() => toAudition({ replace: true }));
  });

  const words = isShown && (
    <>
      <h2 id="summary">{titleOf(session, missing)}</h2>
      <dl>
        {why && <Fact name="What failed" value={why} />}
        <Fact name="Kept" value={keptWords(made, all.filter(wasDeleted).length, waiting)} />
        <Fact name="GPU" value={gpuFact(session)} />
      </dl>
    </>
  );
  return (
    <section
      aria-labelledby="summary"
      className={isShown ? styles.notice : styles.nothing}
      data-kind={wrong ? 'danger' : undefined}
    >
      <Status as="div" className={styles.said}>
        {!wrong && words}
      </Status>
      {wrong && isShown && (
        <div role="alert" className={styles.said}>
          {words}
        </div>
      )}
      {isShown && (
        <div className={styles.buttons}>
          {newTracks > 0 && (
            <Ask
              kind="primary"
              waits={waits}
              onClick={() => {
                press(toAudition);
              }}
            >
              {auditionOf(newTracks)}
            </Ask>
          )}
          <Ask
            kind="secondary"
            waits={waits}
            onClick={() => {
              press(leave);
            }}
          >
            {missing ? `Make the missing ${String(missing)}` : 'Make more'}
          </Ask>
        </div>
      )}
      {trouble && <p role="alert">The summary was not left. {trouble}</p>}
    </section>
  );
}

const { counts, edits, own } = NOTHING_CHOSEN;
const NONE: Partial<Choice> = { counts, edits, own };

/** Of those that were `made`. */
function keptWords(made: number, deleted: number, waiting: number): string {
  const kept = made - deleted;
  const were = deleted === 1 ? 'was' : 'were';
  if (made === 0) return 'No track was finished.';
  if (kept === 0) return `None. ${tracks(deleted)} ${were} made, and deleted since.`;
  const words = `${tracks(kept)}, copied to the library${waitingWords(waiting, kept)}.`;
  return deleted ? `${words} ${String(deleted)} more ${were} deleted since.` : words;
}

function waitingWords(waiting: number, kept: number): string {
  if (waiting === 0) return '';
  if (waiting === kept) return ' and waiting for an audition';
  return `, ${String(waiting)} of them waiting for an audition`;
}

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

function gpuFact({ price, cost, released_at, maybe_rented }: Session): string {
  if (!maybe_rented) return 'None was rented. Nothing was charged.';
  const released = `Released at ${timeOfDay(released_at)}.`;
  return price === null
    ? `${released} It is not known whether one was rented before, and charged.`
    : `${released} Final cost ${dollars(cost)}.`;
}
