import { type News, releaseAgain } from '../session/api';
import { usePress } from '../session/usePress';
import { Ask } from './Ask';
import styles from './Make.module.css';

/**
 * The provider has not confirmed the release: the one state that wants the operator at once. Syntone tries again by
 * itself until the GPU has stopped itself, and the button makes the next try come now.
 */
export function NotReleased({ release }: { release: News['release'] }) {
  const { state, press } = usePress(releaseAgain);
  return (
    <section aria-labelledby="not-released" className={styles.notice} data-kind="danger">
      <div role="alert" className={styles.said}>
        <h2 id="not-released">Release not confirmed</h2>
        <p>
          The provider has not confirmed that the GPU is released. It may still be rented and cost
          money.
        </p>
        {release.why && <p>{release.why}</p>}
        <p>
          {release.stopped_trying
            ? 'By now the GPU should have stopped itself, as its limit is spent. Syntone does not try again by itself: press Release again.'
            : 'Syntone tries again by itself, after longer and longer pauses. Release again tries now. ' +
              'Keep the lid open: while this computer sleeps, nothing is tried.'}
        </p>
      </div>
      <div className={styles.buttons}>
        <Ask kind="secondary" waits={state === 'asking' || release.asking} onClick={press}>
          Release again
        </Ask>
      </div>
      {release.asking && <p role="status">Asking the provider.</p>}
      {state === 'failed' && <p role="alert">Syntone did not answer. Press it again.</p>}
    </section>
  );
}
