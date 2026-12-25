import { useSession } from '../session/useSession';
import { Choose } from './Choose';
import styles from './Make.module.css';
import { NotReleased } from './NotReleased';
import { Running } from './Running';
import { useKeptFocus } from './useKeptFocus';

/** Choosing a batch, and the session that makes it. */
export function Make() {
  const { news, lost } = useSession();
  const kept = useKeptFocus();
  const notReleased = news?.release.unconfirmed && <NotReleased release={news.release} />;
  return (
    <main aria-label="Make" className={styles.page} {...kept}>
      {lost && (
        <p role="alert" className={styles.lost}>
          Syntone does not answer. {news && 'This is what it said last.'}
        </p>
      )}
      {news?.session ? (
        // By its id: what was pressed for one session is not pressed for the next.
        <Running key={news.session.id} session={news.session}>
          {notReleased}
        </Running>
      ) : (
        <>
          {notReleased}
          {news && <Choose />}
        </>
      )}
    </main>
  );
}
