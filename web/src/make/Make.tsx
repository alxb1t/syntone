import { useState } from 'react';

import { useSession } from '../session/useSession';
import { Choose } from './Choose';
import styles from './Make.module.css';
import { NotReleased } from './NotReleased';
import { Running } from './Running';

/** Choosing a batch, and the session that makes it. */
export function Make() {
  const { news, lost } = useSession();
  // How many tracks of each ticked preset, by its name. Kept here, so that it outlives a session.
  const [counts, setCounts] = useState<Record<string, number>>({});
  return (
    <main aria-label="Make" className={styles.page}>
      {lost && (
        <p role="alert" className={styles.lost}>
          Syntone does not answer. {news && 'This is what it said last.'}
        </p>
      )}
      {news?.release.unconfirmed && <NotReleased release={news.release} />}
      {news &&
        (news.session ? (
          <Running session={news.session} />
        ) : (
          <Choose counts={counts} onChange={setCounts} />
        ))}
    </main>
  );
}
