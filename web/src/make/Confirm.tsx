import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { Button, Status } from '../parts';
import { type Batch, type Offer, startSession, whyNot } from '../session/api';
import { useMost, useSession } from '../session/useSession';
import { dollars, tracks } from '../session/words';
import { AmountField } from './AmountField';
import { Ask } from './Ask';
import { overLimit } from './batch';
import { useChoice } from './choice';
import { amountsFor, cheapest, estimate, freeButDearer, offerFor, upTo } from './estimate';
import { Fact } from './Fact';
import styles from './Make.module.css';
import { amount, bound, shortName } from './numbers';

interface ConfirmProps {
  batch: Batch['tracks'];
  limit: number;
  offers: Offer[];
  /** Why nothing can be rented now, whatever is asked for. */
  noGpu: string | null;
  onClose: () => void;
}

/**
 * Where a GPU is rented. One other place rents: the button of a session that waits for a GPU, `NoStock` in
 * `Running.tsx`. A check on renting belongs to both.
 */
export function Confirm({ batch, limit, offers, noGpu, onClose }: ConfirmProps) {
  const { tell } = useSession();
  const { choice, change } = useChoice();
  const dialog = useRef<HTMLDialogElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const [asking, setAsking] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  useEffect(() => {
    // It keeps the focus inside, and gives it back when it is closed.
    dialog.current?.showModal();
    back.current?.focus();
  }, []);

  // Gives the focus back, and is gone at once: the browser tells of the closing only later, and a Return meanwhile, on
  // the button that opened it, would be lost.
  const close = () => {
    dialog.current?.close();
    onClose();
  };

  const most = useMost().amount;
  const highestPrice = amount(choice.highestPrice, most);
  const offer = highestPrice === null ? undefined : offerFor(offers, highestPrice);
  const about = estimate(batch, offer?.price ?? 0);
  const wrong =
    noGpu ??
    (highestPrice === null
      ? `The highest price is ${bound(choice.highestPrice, most)}.`
      : wrongPrice(highestPrice, offers)) ??
    overLimit(batch, limit, offer, upTo(offers, highestPrice ?? 0));
  const dearer = highestPrice === null ? undefined : freeButDearer(offers, highestPrice);
  // What the batch needs there, when it is more than the limit: the dearer GPU is taken with both.
  const needs = dearer && amountsFor(batch, dearer, offers);
  const more = needs && needs.limit > limit ? needs.limit : undefined;
  // Of more than the server takes, this dialog could show nothing, and would be gone with the focus.
  const payable =
    needs && Math.max(needs.highestPrice, more ?? 0) <= most
      ? { gpu: dearer, highestPrice: needs.highestPrice }
      : undefined;
  // What was seen of the offers when this was opened, or when the dearer GPU was taken.
  const [seen, setSeen] = useState(offers);
  const [taken, setTaken] = useState<Offer>();
  const before = highestPrice === null ? undefined : offerFor(seen, highestPrice);

  const isPayable = payable !== undefined;
  useEffect(() => {
    // The button that pays more goes when it is pressed, or when its GPU is taken too. It may have had the focus.
    if (!isPayable && document.activeElement === document.body) back.current?.focus();
  }, [isPayable]);

  const payUpTo = ({ gpu, highestPrice }: NonNullable<typeof payable>) => {
    change(() => ({
      highestPrice: highestPrice.toFixed(2),
      ...(more !== undefined && { limit: more.toFixed(2) }),
    }));
    setSeen(offers);
    setTaken(gpu);
  };

  const rent = async () => {
    if (highestPrice === null) return;
    setAsking(true);
    setTaken(undefined); // said once
    setRefusal(null);
    try {
      tell(await startSession({ limit, highest_price: highestPrice, tracks: batch }));
    } catch (wrong) {
      flushSync(() => {
        setRefusal(whyNot(wrong));
        setAsking(false);
      });
      back.current?.focus(); // from the button that rents: another Return does not rent
    }
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="confirm"
      // It may open with something to say. The statuses tell only what changes after that.
      aria-describedby="only-dearer why-not"
      className={styles.confirm}
      onClose={() => {
        if (dialog.current) onClose(); // the browser closed it by itself
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (!asking) close();
      }}
    >
      <h2 id="confirm">Rent a GPU and make {tracks(about.tracks)}</h2>
      <div className={styles.figures}>
        <div className={styles.stack}>
          <div className={styles.figure}>{offer ? dollars(about.cost) : '–'}</div>
          <div
            className={styles.under}
          >{`${offer ? 'about, ' : ''}in about ${String(Math.ceil(about.minutes))} min`}</div>
        </div>
        <div className={styles.stack}>
          <div className={styles.figure}>{dollars(limit)}</div>
          <div className={styles.under}>limit, cannot be passed</div>
        </div>
      </div>
      <dl>
        <Fact name="GPU" value={offer?.gpu ?? 'none'} />
        <Fact name="Price" value={offer ? `${dollars(offer.price)} an hour` : '–'} />
        <Fact
          name={<label htmlFor="highest-price">Highest price</label>}
          value={
            <AmountField
              id="highest-price"
              value={choice.highestPrice}
              onChange={(highestPrice) => {
                change(() => ({ highestPrice }));
              }}
              after="an hour"
            />
          }
        />
        <Fact name="Released" value="when the batch is done, when you stop it, or at the limit" />
      </dl>
      {offer && before && <Changed before={before} now={offer} />}
      <div className={dearer ? styles.dearer : styles.nothing}>
        <Status id="only-dearer">
          {dearer &&
            `No GPU up to this price is free now. The ${shortName(dearer.gpu)} is, ` +
              `at ${dollars(dearer.price)} an hour.`}
        </Status>
        {payable && (
          <Button
            kind="small"
            disabled={asking}
            onClick={() => {
              payUpTo(payable);
            }}
          >
            {`Pay up to ${dollars(payable.highestPrice)} an hour` +
              (more === undefined ? '' : `, with a limit of ${dollars(more)}`)}
          </Button>
        )}
      </div>
      <Status id="why-not">{wrong}</Status>
      <Status unseen>
        {asking && 'Renting.'}
        {taken &&
          offer &&
          isSame(taken, offer) &&
          `It is the ${shortName(offer.gpu)} now, at ${dollars(offer.price)} an hour. ` +
            `The limit is ${dollars(limit)}.`}
      </Status>
      {refusal && <p role="alert">The session was not started. {refusal}</p>}
      <div className={styles.buttons}>
        <Ask kind="secondary" ref={back} waits={asking} onClick={close}>
          Back
        </Ask>
        <Ask
          kind="primary"
          waits={asking}
          disabled={!asking && wrong !== null}
          onClick={() => void rent()}
        >
          {offer ? `Rent now, about ${dollars(about.cost)}, limit ${dollars(limit)}` : 'Rent now'}
        </Ask>
      </div>
    </dialog>
  );
}

const isSame = (one: Offer, other: Offer) => one.gpu === other.gpu && one.price === other.price;

/** The offers are read again while the confirmation is open: what it says is not to change unseen. */
function Changed({ before, now }: { before: Offer; now: Offer }) {
  if (isSame(before, now)) return null;
  const price = `${dollars(now.price)} an hour`;
  return (
    <p role="alert">
      {before.gpu === now.gpu
        ? `The price has changed: it is ${price} now. `
        : `It is another GPU now: the ${now.gpu} at ${price}. `}
      {`Before, it was the ${before.gpu} at ${dollars(before.price)} an hour.`}
    </p>
  );
}

/** Why no GPU can be had for this. */
function wrongPrice(highest: number, offers: Offer[]): string | null {
  if (offerFor(offers, highest)) return null;
  const cheap = cheapest(offers);
  const least = cheap ? ` The cheapest costs ${dollars(cheap.price)}.` : '';
  return `No GPU costs ${dollars(highest)} an hour or less.${least}`;
}
