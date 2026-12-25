import { SessionPill } from '../parts';
import { useSession } from './useSession';
import { clock, dollars } from './words';

/** The session pill, as the server last confirmed. */
export function CurrentPill() {
  const { news } = useSession();
  const practice = news?.practice;
  const session = news?.session;

  if (news?.release.unconfirmed) return <SessionPill state="unconfirmed" practice={practice} />;
  // When none was rented, there is none to have been released.
  if (!session || (session.state === 'released' && session.price === null)) {
    return <SessionPill state="idle" practice={practice} />;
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
          detail={`${dollars(session.cost)} spent`}
          practice={practice}
        />
      );
    default:
      return <SessionPill state={session.state} practice={practice} />;
  }
}
