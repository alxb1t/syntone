import { useEffect, useRef, useState } from 'react';

import { Button } from '../parts';
import { type Batch, type Offer, startSession } from '../session/api';
import { useSession } from '../session/useSession';
import { dollars, tracks } from '../session/words';
import { Fact } from './Choose';
import type { estimate } from './estimate';
import styles from './Make.module.css';

interface ConfirmProps {
  batch: Batch;
  about: ReturnType<typeof estimate>;
  /** The GPU that will most likely be rented. */
  offer: Offer;
  onBack: () => void;
}

/** The one place of the app where a GPU is rented. */
export function Confirm({ batch, about, offer, onBack }: ConfirmProps) {
  const { tell } = useSession();
  const dialog = useRef<HTMLDialogElement>(null);
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    dialog.current?.showModal(); // the focus goes to its first button: Back
  }, []);

  const rent = async () => {
    setAsking(true);
    setFailed(false);
    try {
      tell(await startSession(batch));
    } catch {
      setFailed(true);
      setAsking(false);
    }
  };

  const [cost, limit] = [dollars(about.cost), dollars(batch.limit)];
  return (
    <dialog ref={dialog} aria-labelledby="confirm" className={styles.confirm} onClose={onBack}>
      <h2 id="confirm">Rent a GPU and make {tracks(about.tracks)}</h2>
      <div className={styles.figures}>
        <div>
          <div className={styles.figure}>{cost}</div>
          <div className={styles.under}>about, in about {Math.ceil(about.minutes)} min</div>
        </div>
        <div>
          <div className={styles.figure}>{limit}</div>
          <div className={styles.under}>limit, cannot be passed</div>
        </div>
      </div>
      <dl>
        <Fact name="GPU" value={offer.gpu} />
        <Fact name="Price" value={`${dollars(offer.price)} an hour`} />
        <Fact name="Highest price" value={`${dollars(batch.highest_price)} an hour`} />
        <Fact name="Released" value="when the batch is done, when you stop it, or at the limit" />
      </dl>
      {failed && <p role="alert">The session could not be started.</p>}
      <div className={styles.buttons}>
        <Button kind="secondary" onClick={onBack}>
          Back
        </Button>
        <Button kind="primary" disabled={asking} onClick={() => void rent()}>
          Rent now, about {cost}, limit {limit}
        </Button>
      </div>
    </dialog>
  );
}
