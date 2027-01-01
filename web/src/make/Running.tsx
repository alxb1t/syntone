import type { ReactNode } from 'react';

import { CrossIcon, Status, TickIcon, Unseen } from '../parts';
import {
  getOffers,
  getPresets,
  type Offer,
  type Session,
  startSession,
  stopSession,
} from '../session/api';
import { usePress } from '../session/usePress';
import { useMost } from '../session/useSession';
import { clock, COST_NOT_KNOWN, dollars, timeOfDay } from '../session/words';
import { Ask } from './Ask';
import { Bar } from './Bar';
import { useChoice } from './choice';
import { dearest, estimate, freeButDearer, limitFor, upTo } from './estimate';
import styles from './Make.module.css';
import { batchOf, missingFrom } from './missing';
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
  return (
    <>
      <Steps session={session} />
      <div className={styles.session}>
        <div className={styles.figures}>
          <Figures session={session} />
          <Beside session={session} />
        </div>
        <Status>{session.state === 'running' && LID}</Status>
        {children}
        {session.why_not_over !== null && <NotOver why={session.why_not_over} />}
        <NoStock session={session} />
        <Summary session={session} />
        <Tracks session={session} />
      </div>
    </>
  );
}

/**
 * What only the operator can do for the limit. No rule of Syntone keeps a computer awake whose lid is closed, and
 * asleep it releases nothing: the GPU then stops itself, once all of the limit is spent.
 */
const LID =
  'Keep the lid open until the GPU is released. ' +
  'While this computer sleeps, the GPU runs on until the limit is spent.';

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
            {/* What the sign and the colour say. That it failed is said beside it. */}
            {state !== 'failed' && <Unseen>{state}</Unseen>}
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

/** At the right of the figures: the way to stop it, and then what it still does. Without either, it is not seen. */
function Beside({ session }: { session: Session }) {
  const { over, state, why_not_over } = session;
  // What is said of a release that is not confirmed is a notice of its own, and so is why it cannot be brought to its end.
  const isSeen = !over && state !== 'unconfirmed' && why_not_over === null && !hasNoStock(session);
  const does = isSeen ? stillDoes(session) : null;
  return (
    <div className={isSeen ? styles.stop : styles.nothing}>
      {isSeen && does === null && <StopNow session={session} />}
      <Status>{does}</Status>
    </div>
  );
}

/** In the page only while it is seen: that a press failed is not said again when the button comes back. */
function StopNow({ session }: { session: Session }) {
  const { state, press } = usePress(() => stopSession(session));
  return (
    <>
      <Ask kind="danger" waits={state === 'asking' || state === 'asked'} onClick={press}>
        Stop now
      </Ask>
      {state === 'failed' && <p role="alert">Syntone did not answer. Press it again.</p>}
      <p>Releases the GPU. Keeps what is already made.</p>
    </>
  );
}

/**
 * The GPU is released, and the session cannot be written to its end, as on a full disk. The server tries again by itself,
 * but only the operator can make room: so it is said as loud as a failure.
 */
function NotOver({ why }: { why: string }) {
  return (
    <section aria-labelledby="not-over" className={styles.notice} data-kind="danger">
      <div role="alert" className={styles.said}>
        <h2 id="not-over">The end cannot be written</h2>
        <p>{why}</p>
      </div>
    </section>
  );
}

/** What one press rents, and up to which amounts: the button says them. */
interface Rental {
  gpu: string;
  highestPrice: number;
  /** The session's own, or what its batch needs on this GPU, when that is more. */
  limit: number;
  /** The estimate, in dollars. */
  about: number;
}

/** The session's batch on a GPU that is dearer than its highest price. */
function rentalOn(gpu: Offer, offers: Offer[], session: Session): Rental {
  const batch = batchOf(session);
  const needs = limitFor(batch, dearest(gpu, upTo(offers, gpu.price)));
  return {
    gpu: gpu.gpu,
    highestPrice: gpu.price,
    limit: Math.max(session.limit, needs),
    about: estimate(batch, gpu.price).cost,
  };
}

/** It tried to rent a GPU, and goes on trying. */
const hasNoStock = ({ state, tries, ending }: Session) =>
  state === 'waiting' && tries > 0 && !ending;

/** What there is to do after its ending. */
function stillDoes({ state, ending, gpu }: Session): string | null {
  if (state === 'released') return 'Measuring what was copied.';
  if (!ending) return null;
  return gpu === null ? 'Ending the session.' : 'Releasing the GPU.';
}

/** So often it is asked which GPUs are free, in seconds: as often as the server tries to rent one. */
const nextOffers = () => 30;

/**
 * A session that waits for a GPU. Its second button rents a dearer one at once: the one place that rents beside the
 * confirmation, `Confirm.tsx`. A check on renting belongs to both.
 */
function NoStock({ session }: { session: Session }) {
  const { started_at, tries, why_none, highest_price } = session;
  const { change } = useChoice();
  const isSeen = hasNoStock(session);
  const offers = useAnswer(isSeen ? getOffers : null, nextOffers).answer?.offers ?? [];
  const batch = batchOf(session);
  const dearer = freeButDearer(offers, highest_price);
  const most = useMost().amount;
  const found = dearer && rentalOn(dearer, offers, session);
  // For more than the server takes, the wait would be given up for nothing.
  const rental = found && Math.max(found.highestPrice, found.limit) <= most ? found : undefined;
  const asked = upTo(offers, highest_price).map(({ gpu }) => shortName(gpu));
  const { state, press } = usePress(async (rent?: Rental) => {
    // Its batch is chosen again, of which the page knows nothing after a reload. The stop is asked for at once.
    const presets = getPresets().catch(() => null);
    const news = await stopSession(session);
    const known = await presets;
    const amounts = rent && {
      limit: rent.limit.toFixed(2),
      highestPrice: rent.highestPrice.toFixed(2),
    };
    if (known) change(() => ({ ...missingFrom(session, known), ...amounts }));
    if (!rent) return news;
    // Refused, the batch is chosen for this GPU, and its confirmation is one press away.
    const { limit, highestPrice } = rent;
    return startSession({ limit, highest_price: highestPrice, tracks: batch }).catch(() => news);
  });
  const waits = state === 'asking' || state === 'asked';
  const count = `${String(tries)} ${tries === 1 ? 'try' : 'tries'}`;
  return (
    <section
      aria-labelledby="no-stock"
      className={isSeen ? styles.notice : styles.nothing}
      data-kind="accent"
    >
      <Status as="div" className={styles.said}>
        {isSeen && (
          <>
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
          </>
        )}
      </Status>
      {isSeen && (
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
          {rental && (
            <Ask
              kind="secondary"
              waits={waits}
              onClick={() => {
                press(rental);
              }}
            >
              {`Rent the ${shortName(rental.gpu)} now: about ${dollars(rental.about)}, ` +
                `limit ${dollars(rental.limit)}`}
            </Ask>
          )}
        </div>
      )}
      {isSeen && state === 'failed' && <p role="alert">Syntone did not answer. Press it again.</p>}
    </section>
  );
}
