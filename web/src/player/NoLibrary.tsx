/** What a place says while there is no library to show, or nothing in it. */

import { Link } from 'react-router';

import { Status } from '../parts';
import { useSession } from '../session/useSession';
import styles from './NoLibrary.module.css';
import { usePlayerPart } from './PlayerProvider';

/** Only while the server does not answer, or not with the library. What is wrong, as far as the news of the session tell. */
export function Away() {
  const isAway = usePlayerPart(({ isAway }) => isAway);
  const { trouble } = useSession();
  return (
    <Status className={styles.away}>
      {isAway && `${trouble ?? 'The library cannot be read.'} Trying again.`}
    </Status>
  );
}

export function NoTracksYet() {
  return (
    <>
      <h1 tabIndex={-1} className={styles.title}>
        No tracks yet
      </h1>
      <p className={styles.line}>
        Tracks are made in <Link to="/make">Make</Link>.
      </p>
    </>
  );
}
