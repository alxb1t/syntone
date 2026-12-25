import { useEffect, useRef } from 'react';

import { useSession } from '../session/useSession';
import { usePlayer } from './PlayerProvider';

/**
 * Has the player read the library again when the session has made another track, and when the page is seen again: what
 * the Mac app or another page has changed meanwhile is there too then.
 */
export function NewTracks() {
  const { player } = usePlayer();
  const { news } = useSession();
  const session = news?.session;
  const made = session?.tracks.filter(({ state }) => state === 'made');
  const ids = made?.map(({ track }) => track).join();
  const isOld = session?.seen;
  const known = useRef<string>(undefined);

  useEffect(() => {
    if (ids === undefined || ids === known.current) return;
    // One that was over before this page was opened has made nothing since.
    const isFirst = known.current === undefined;
    known.current = ids;
    if (ids && !(isFirst && isOld)) void player.readAgain();
  }, [player, ids, isOld]);

  useEffect(() => {
    const onSeen = () => {
      if (!document.hidden) void player.readAgain();
    };
    document.addEventListener('visibilitychange', onSeen);
    return () => {
      document.removeEventListener('visibilitychange', onSeen);
    };
  }, [player]);

  return null;
}
