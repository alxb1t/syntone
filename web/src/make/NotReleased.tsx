import { Button } from '../parts';
import { type News, releaseAgain } from '../session/api';
import { usePress } from '../session/usePress';
import styles from './Make.module.css';

/** The provider has not confirmed the release: the one state that wants the operator at once. */
export function NotReleased({ release }: { release: News['release'] }) {
  const { state, press } = usePress(releaseAgain);
  return (
    <section aria-labelledby="not-released" className={styles.notice} data-kind="danger">
      <h2 id="not-released">Release not confirmed</h2>
      <p>
        The provider has not confirmed that the GPU is released. It may still be rented and cost
        money.
      </p>
      {release.asking && <p>Asking the provider.</p>}
      {state === 'failed' && <p role="alert">Syntone did not answer. Press it again.</p>}
      <div className={styles.buttons}>
        <Button kind="secondary" disabled={state === 'asking' || release.asking} onClick={press}>
          Release again
        </Button>
      </div>
    </section>
  );
}
