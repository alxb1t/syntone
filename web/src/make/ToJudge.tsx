import { useNavigate } from 'react-router';

import { Button } from '../parts';
import { auditionOf, tracks } from '../session/words';
import styles from './Make.module.css';

/** The way to an audition that was left halfway, or not begun. */
export function ToJudge({ newTracks }: { newTracks: number }) {
  const navigate = useNavigate();
  return (
    <section aria-labelledby="to-judge" className={styles.toJudge}>
      <h2 id="to-judge">{`${tracks(newTracks)} ${newTracks === 1 ? 'is' : 'are'} new`}</h2>
      <Button kind="secondary" onClick={() => void navigate('/make/audition')}>
        {auditionOf(newTracks)}
      </Button>
    </section>
  );
}
