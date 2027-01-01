import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { Button, Status } from '../parts';
import { getOffers, type Offers, type Release } from '../session/api';
import { useMost, useSession } from '../session/useSession';
import { dollars, tracks } from '../session/words';
import { AmountField } from './AmountField';
import { overLimit, type Part, wrongIn } from './batch';
import { useChoice } from './choice';
import { Confirm } from './Confirm';
import {
  cheapest,
  type Cost,
  dearest,
  estimate,
  limitFor,
  limitMinutes,
  making,
  offerFor,
  SETUP_MINUTES,
  upTo,
} from './estimate';
import { Fact } from './Fact';
import styles from './Make.module.css';
import { amount, bound, HIGHEST_PRICE } from './numbers';
import { SOON, useAnswer } from './useAnswer';

/** After so many seconds price and stock are read again: soon, when the provider did not tell them. */
const nextOffers = ({ why_none }: Offers) => (why_none === null ? 60 : SOON);

/** What the batch will take and cost, up to which limit, and the way to the confirmation. */
export function BatchSummary({ parts }: { parts: Part[] }) {
  const { release } = useSession();
  const most = useMost();
  const { choice, change } = useChoice();
  const asked = useAnswer(getOffers, nextOffers);
  const [reviewing, setReviewing] = useState(false);
  const review = useRef<HTMLButtonElement>(null);

  const batch = parts.map((part) => part.asked);
  const offers = asked.answer?.offers ?? [];
  const highestPrice = amount(choice.highestPrice, most.amount) ?? Number(HIGHEST_PRICE);
  const fitting = offerFor(offers, highestPrice);
  // The next step can raise the highest price: until then the figures are those of the cheapest one.
  const offer = fitting ?? cheapest(offers);
  const about = estimate(batch, offer?.price ?? 0);
  const limit = amount(choice.limit, most.amount);

  // Only for what can be changed here: the confirmation, where the highest price is, looks at the dearer GPUs.
  const noGpu = whyNotNow(release) ?? whyNoGpu(asked);
  const wrong = noGpu ?? wrongIn(parts, most.tracks);
  const dear = offer && dearest(offer, upTo(offers, highestPrice));
  // It is told above the button, with the way out of it, and not under it as the others. Without one it is as they are.
  const tooLow = wrong === null && limit !== null ? overLimit(batch, limit, offer) : null;
  const needs = dear && tooLow !== null ? limitFor(batch, dear) : undefined;
  const enough = needs !== undefined && needs <= most.amount ? needs : undefined;
  const whyNot =
    wrong ?? (limit === null ? `The spend limit is ${bound(choice.limit, most.amount)}.` : tooLow);
  const note = fitting
    ? 'Nothing is rented yet.'
    : `No GPU costs ${dollars(highestPrice)} an hour or less. ` +
      'The highest price can be changed in the next step.';

  return (
    <aside aria-label="This batch" className={styles.batch}>
      <h2>This batch</h2>
      <div className={styles.stack}>
        <div className={styles.figure}>{dollars(about.tracks ? about.cost : 0)}</div>
        {about.tracks > 0 && (
          <div className={styles.under}>
            {`about, for ${tracks(about.tracks)} in about ${String(Math.ceil(about.minutes))} min`}
          </div>
        )}
      </div>
      {parts.length > 0 && (
        <dl>
          {parts.map(({ name, edited, asked }) => (
            <Fact
              key={`${name} ${asked.preset === null ? 'own' : ''}`}
              name={edited ? `${name}, edited` : name}
              value={tracks(asked.count)}
            />
          ))}
        </dl>
      )}
      <hr />
      <dl>
        <Fact name="Set-up" value={`about ${String(SETUP_MINUTES)} min`} />
        {parts.length > 0 && <Fact name="Making" value={making(batch)} />}
        {offer && <Fact name="GPU" value={offer.gpu} />}
        {offer && <Fact name="Price" value={`${dollars(offer.price)} an hour`} />}
      </dl>
      <hr />
      <div className={styles.limit}>
        <label htmlFor="limit">Spend limit</label>
        <AmountField
          id="limit"
          value={choice.limit}
          onChange={(limit) => {
            change(() => ({ limit }));
          }}
        />
      </div>
      <p className={styles.means}>{limitMeans(limit, dear)}</p>
      <div className={enough === undefined ? styles.nothing : styles.tooLow}>
        <Status>{enough !== undefined && tooLow}</Status>
        {enough !== undefined && (
          <Button
            kind="small"
            onClick={() => {
              flushSync(() => {
                change(() => ({ limit: enough.toFixed(2) }));
              });
              review.current?.focus(); // the button that had it is gone
            }}
          >
            {`Raise the limit to ${dollars(enough)}`}
          </Button>
        )}
      </div>
      <Button
        ref={review}
        kind="primary"
        disabled={whyNot !== null}
        onClick={() => {
          setReviewing(true);
        }}
      >
        Review and rent
      </Button>
      <Status className={styles.note}>{(enough === undefined ? whyNot : null) ?? note}</Status>
      {reviewing && limit !== null && (
        <Confirm
          batch={batch}
          limit={limit}
          offers={offers}
          noGpu={noGpu}
          onClose={() => {
            setReviewing(false);
          }}
        />
      )}
    </aside>
  );
}

function limitMeans(limit: number | null, gpu: Cost | undefined): string {
  const always = 'The session cannot pass it.';
  if (limit === null || !gpu) return always;
  const minutes = limitMinutes(limit, gpu);
  if (minutes < 1) return always; // why it is too low is said at the button
  const price = dollars(gpu.price);
  if (gpu.kept) {
    return (
      `${always} At up to ${price} an hour the GPU is released after ${String(minutes)} min at the latest: ` +
      'the limit has to pay for a slow start and the stop, too.'
    );
  }
  return `${always} At ${price} an hour it is reached after ${String(minutes)} min, and the GPU is released.`;
}

/** Why nothing is rented before an earlier GPU is known to be released. */
function whyNotNow(release: Release | null): string | null {
  if (release?.unconfirmed) return 'The GPU before is not confirmed as released.';
  if (release?.asking) return 'Asking the provider whether the GPU before is released.';
  return null;
}

/** Why nothing can be rented now, whatever is ticked. */
function whyNoGpu({ answer, failed }: { answer?: Offers; failed: boolean }): string | null {
  if (failed) return 'The price of a GPU could not be read.';
  if (!answer) return 'Reading the price of a GPU.';
  return answer.why_none ?? (answer.offers.length ? null : 'There is no GPU to rent.');
}
