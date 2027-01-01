import { Status } from '../parts';
import { type News, releaseAgain } from '../session/api';
import { usePress } from '../session/usePress';
import { Ask } from './Ask';
import styles from './Make.module.css';

/**
 * The provider has not confirmed the release: the one state that wants the operator at once. Syntone tries again by
 * itself until it is confirmed, and the button makes the next try come now.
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
          {release.should_have_stopped
            ? 'By now the GPU should have stopped itself, as its limit is spent. ' +
              'Syntone goes on trying to delete it, at least every 5 minutes. Release again tries now.'
            : 'Syntone tries again by itself, after longer and longer pauses. Release again tries now. ' +
              'Keep the lid open: while this computer sleeps, nothing is tried.'}
        </p>
      </div>
      <div className={styles.buttons}>
        <Ask kind="secondary" waits={state === 'asking' || release.asking} onClick={press}>
          Release again
        </Ask>
      </div>
      <Status>{release.asking && 'Asking the provider.'}</Status>
      {state === 'failed' && <p role="alert">Syntone did not answer. Press it again.</p>}
    </section>
  );
}
