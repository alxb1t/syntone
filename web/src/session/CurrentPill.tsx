import { SessionPill } from '../parts';
import type { Session } from './api';
import { useSession } from './useSession';
import { clock, COST_NOT_KNOWN, dollars } from './words';

/** The session pill, as the server last confirmed. When it does not answer, what it said of a GPU may be long over. */
export function CurrentPill() {
  const { news, lost } = useSession();
  const practice = news?.practice;
  const session = news?.session;

  if (news?.release.unconfirmed) return <SessionPill state="unconfirmed" practice={practice} />;
  if (!news || lost) {
    const detail = lost ? 'Syntone does not answer' : 'no answer yet';
    return <SessionPill state="unknown" detail={detail} practice={practice} />;
  }
  // When none was rented, there is none to be released.
  if (
    !session ||
    (session.ending && !session.maybe_rented) ||
    isDoneWith(session, news.new_tracks)
  ) {
    return <SessionPill state="idle" practice={practice} />;
  }
  if (session.state === 'waiting' && session.ending) {
    return <SessionPill state="unknown" detail="asking the provider" practice={practice} />;
  }
  switch (session.state) {
    case 'running': {
      const spent = `${dollars(session.cost)} of ${dollars(session.limit)}`;
      const detail = `${clock(session.clock)} · ${spent}`;
      return <SessionPill state="running" detail={detail} practice={practice} />;
    }
    case 'released':
      return (
        <SessionPill
          state="released"
          detail={session.price === null ? COST_NOT_KNOWN : `${dollars(session.cost)} spent`}
          practice={practice}
        />
      );
    default:
      return <SessionPill state={session.state} practice={practice} />;
  }
}

/** After the release: every track is judged. When it made none, its summary was left. */
function isDoneWith({ over, seen, tracks }: Session, newTracks: number): boolean {
  const hasMade = tracks.some(({ state }) => state === 'made');
  return over && newTracks === 0 && (hasMade || seen);
}
