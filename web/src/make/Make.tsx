import { useSession } from '../session/useSession';
import { useKeptFocus } from '../shell/useKeptFocus';
import { Choose } from './Choose';
import styles from './Make.module.css';
import { NotReleased } from './NotReleased';
import { Running } from './Running';
import { ToJudge } from './ToJudge';

/** Choosing a batch, and the session that makes it, until its summary is left. */
export function Make() {
  const { news, release, trouble } = useSession();
  const kept = useKeptFocus();
  const session = news?.session?.seen ? null : news?.session;
  return (
    <main aria-label="Make" className={styles.page} {...kept}>
      <title>Make – Syntone</title>
      {trouble !== null && (
        <p role="alert" className={styles.trouble}>
          {trouble} {news && 'This is what it said last.'}
        </p>
      )}
      {/* One place, whatever is below it: so its button keeps the focus, and what became of its press. */}
      {release?.unconfirmed && <NotReleased release={release} />}
      {session ? (
        // By its id: what was pressed for one session is not pressed for the next.
        <Running key={session.id} session={session} />
      ) : (
        <>
          {news && news.new_tracks > 0 && <ToJudge newTracks={news.new_tracks} />}
          {news && <Choose />}
        </>
      )}
    </main>
  );
}
