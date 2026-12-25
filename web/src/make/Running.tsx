import type { ReactNode } from 'react';

import { CrossIcon, TickIcon } from '../parts';
import { type Session, stopSession } from '../session/api';
import { usePress } from '../session/usePress';
import { clock, dollars, timeOfDay } from '../session/words';
import { Ask } from './Ask';
import { Bar } from './Bar';
import styles from './Make.module.css';
import { stepsShown } from './steps';
import { Summary } from './Summary';
import { Tracks } from './Tracks';

interface RunningProps {
  session: Session;
  /** A notice that comes before all that is said of the session. */
  children: ReactNode;
}

/** The session as the server last told it: its steps, its clock and cost, and its tracks. */
export function Running({ session, children }: RunningProps) {
  const noStock = session.state === 'waiting' && session.tries > 0;
  return (
    <>
      <Steps session={session} />
      <div className={styles.session}>
        <div className={styles.figures}>
          <Figures session={session} />
          {!noStock && <Beside session={session} />}
        </div>
        {children}
        {noStock && <NoStock session={session} />}
        {session.over && <Summary session={session} />}
        <Tracks session={session} />
      </div>
    </>
  );
}

function Steps({ session }: { session: Session }) {
  return (
    <section className={styles.steps}>
      <h1 id="steps" tabIndex={-1}>
        Session
      </h1>
      <ol aria-labelledby="steps">
        {stepsShown(session).map(({ name, words, state, beside }) => (
          <li key={name} data-state={state} aria-current={state === 'now' ? 'step' : undefined}>
            <span aria-hidden="true" className={styles.sign}>
              {state === 'done' && <TickIcon size={10} />}
              {state === 'failed' && <CrossIcon size={10} />}
            </span>
            <span className={styles.words}>{words}</span>
            <span className={styles.took}>{beside}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** What the session's clock is, in each state. */
const CLOCKS = {
  waiting: 'waiting',
  running: 'session clock',
  unconfirmed: 'session clock',
  released: 'ran for',
};

function Figures({ session }: { session: Session }) {
  const { state, cost, limit, price } = session;
  const charged = state === 'released' ? 'final' : `so far, at ${dollars(price ?? 0)} an hour`;
  return (
    <>
      <div className={styles.measure}>
        <div className={styles.big}>{clock(session.clock)}</div>
        <div className={styles.under}>{CLOCKS[state]}</div>
      </div>
      <div className={styles.measure}>
        <div className={styles.cost}>
          <span className={styles.big}>{dollars(cost)}</span>
          <span className={styles.of}>{`of ${dollars(limit)}`}</span>
        </div>
        <Bar share={cost / limit} label={`${dollars(cost)} of the ${dollars(limit)} limit`} />
        <div className={styles.under}>{price === null ? 'nothing charged' : charged}</div>
      </div>
    </>
  );
}

/** At the right of the figures: the way to stop it, and then what it still does. */
function Beside({ session }: { session: Session }) {
  const { state, press } = usePress(() => stopSession(session));
  // What is said of a release that is not confirmed is a notice of its own.
  if (session.over || session.state === 'unconfirmed') return null;
  const does = stillDoes(session);
  return (
    <div className={styles.stop}>
      {does === null && (
        <Ask kind="danger" waits={state === 'asking' || state === 'asked'} onClick={press}>
          Stop now
        </Ask>
      )}
      {state === 'failed' && <p role="alert">Syntone did not answer. Press it again.</p>}
      <p role="status">{does ?? 'Releases the GPU. Keeps what is already made.'}</p>
    </div>
  );
}

/** What there is to do after its ending. */
function stillDoes({ state, ending, gpu }: Session): string | null {
  if (state === 'released') return 'Measuring what was copied.';
  if (!ending) return null;
  return gpu === null ? 'Ending the session.' : 'Releasing the GPU.';
}

function NoStock({ session }: { session: Session }) {
  const { started_at, tries, ending } = session;
  const { state, press } = usePress(() => stopSession(session));
  const waits = state === 'asking' || state === 'asked' || ending !== null;
  const count = `${String(tries)} ${tries === 1 ? 'try' : 'tries'}`;
  return (
    <section aria-labelledby="no-stock" className={styles.notice} data-kind="accent">
      <div role="status" className={styles.said}>
        <h2 id="no-stock">No GPU in stock</h2>
        {/* It counts the tries, which would be read out every half minute. */}
        <p aria-live="off">
          {`Trying again every 30 seconds since ${timeOfDay(started_at)}. ${count} so far. ` +
            'Nothing is rented and nothing is charged while waiting.'}
        </p>
      </div>
      <div className={styles.buttons}>
        <Ask kind="secondary" waits={waits} onClick={press}>
          Give up
        </Ask>
      </div>
      {state === 'failed' && <p role="alert">Syntone did not answer. Press it again.</p>}
    </section>
  );
}
