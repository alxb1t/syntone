import { useEffect, useRef } from 'react';

import { useSession } from '../session/useSession';
import { useThePlayer } from './PlayerProvider';

/**
 * Has the player read the library again when anybody has changed it: the session has made another track, or the Mac app
 * or another page has said something of one. The news of the session, which the page reads every 2 seconds anyhow, tell
 * that. A page that is not seen may read them far less often, so it also reads the library when it is seen again.
 */
export function NewTracks() {
  const player = useThePlayer();
  const { news } = useSession();
  /** The revision for which it was read again. It is not read twice for the same one, unless that failed. */
  const asked = useRef<string>(undefined);

  useEffect(() => {
    const { library } = player.getState();
    if (!news || !library) return;
    const { revision } = news;
    if (revision === library.revision || revision === asked.current) return;
    asked.current = revision;
    void player.readAgain().then((isRead) => {
      if (!isRead) asked.current = undefined;
    });
  }, [player, news]);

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
