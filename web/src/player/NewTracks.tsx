import { useEffect } from 'react';

import { useSession } from '../session/useSession';
import { usePlayer } from './PlayerProvider';

/**
 * Has the player read the library again when the session has made another track, and when the page is seen again: what
 * the Mac app or another page has changed meanwhile is there too then.
 */
export function NewTracks() {
  const { player } = usePlayer();
  const { news } = useSession();
  const made = news?.session?.tracks.filter(({ state }) => state === 'made');
  const ids = made?.map(({ track }) => track).join();

  useEffect(() => {
    if (ids) void player.readAgain();
  }, [player, ids]);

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
