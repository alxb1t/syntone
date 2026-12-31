import type { ReactNode } from 'react';

import { CrossIcon, TickIcon } from '../parts';
import { getOffers, getPresets, type Session, stopSession } from '../session/api';
import { usePress } from '../session/usePress';
import { clock, COST_NOT_KNOWN, dollars, timeOfDay } from '../session/words';
import { Ask } from './Ask';
import { Bar } from './Bar';
import { useChoice } from './choice';
import { freeButDearer, upTo } from './estimate';
import styles from './Make.module.css';
import { missingFrom } from './missing';
import { shortName } from './numbers';
import { stepsShown } from './steps';
import { Summary } from './Summary';
import { Tracks } from './Tracks';
import { useAnswer } from './useAnswer';

interface RunningProps {
  session: Session;
  /** A notice that comes before all that is said of the session. */
  children: ReactNode;
}

/** The session as the server last told it: its steps, its clock and cost, and its tracks. */
export function Running({ session, children }: RunningProps) {
  const noStock = session.state === 'waiting' && session.tries > 0 && !session.ending;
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
  waiting: 'waiting for a free GPU',
  running: 'session clock',
  unconfirmed: 'session clock',
  released: 'ran for',
};

function Figures({ session }: { session: Session }) {
  const { state, cost, limit } = session;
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
        <div className={styles.under}>{charged(session)}</div>
      </div>
    </>
  );
}

/** What the cost is. While it tries to rent a GPU, each try is an open question for a moment. */
function charged({ state, ending, price, maybe_rented }: Session): string {
  if (price !== null)
    return state === 'released' ? 'final' : `so far, at ${dollars(price)} an hour`;
  return maybe_rented && (state !== 'waiting' || ending) ? COST_NOT_KNOWN : 'nothing charged';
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

/** So often it is asked which GPUs are free, in seconds: as often as the server tries to rent one. */
const nextOffers = () => 30;

function NoStock({ session }: { session: Session }) {
  const { started_at, tries, why_none, highest_price } = session;
  const { change } = useChoice();
  const offers = useAnswer(getOffers, nextOffers).answer?.offers ?? [];
  const dearer = freeButDearer(offers, highest_price);
  const asked = upTo(offers, highest_price).map(({ gpu }) => shortName(gpu));
  const { state, press } = usePress(async (highestPrice?: string) => {
    // Its batch is chosen again, of which the page knows nothing after a reload. The stop is asked for at once.
    const presets = getPresets().catch(() => null);
    const news = await stopSession(session);
    const known = await presets;
    if (known) {
      change(() => ({ ...missingFrom(session, known), ...(highestPrice && { highestPrice }) }));
    }
    return news;
  });
  const waits = state === 'asking' || state === 'asked';
  const count = `${String(tries)} ${tries === 1 ? 'try' : 'tries'}`;
  return (
    <section aria-labelledby="no-stock" className={styles.notice} data-kind="accent">
      <div role="status" className={styles.said}>
        <h2 id="no-stock">
          {why_none === null ? 'Waiting for a free GPU' : 'The last try failed'}
        </h2>
        <p>
          {why_none ??
            `All GPUs up to ${dollars(highest_price)} an hour are taken now` +
              `${asked.length ? `: ${asked.join(', ')}` : ''}. Syntone takes the first that is free.`}
        </p>
        {/* It counts the tries, which would be read out every half minute. */}
        <p aria-live="off">
          {`Trying again every 30 seconds since ${timeOfDay(started_at)}. ${count} so far. ` +
            'Nothing is rented and nothing is charged while waiting.'}
        </p>
      </div>
      <div className={styles.buttons}>
        <Ask
          kind="secondary"
          waits={waits}
          onClick={() => {
            press();
          }}
        >
          Give up
        </Ask>
        {dearer && (
          <Ask
            kind="secondary"
            waits={waits}
            onClick={() => {
              press(dearer.price.toFixed(2));
            }}
          >
            {`Choose the ${shortName(dearer.gpu)}, free at ${dollars(dearer.price)} an hour`}
          </Ask>
        )}
      </div>
      {state === 'failed' && <p role="alert">Syntone did not answer. Press it again.</p>}
    </section>
  );
}
