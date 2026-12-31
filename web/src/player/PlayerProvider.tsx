import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';

import { joinMediaKeys } from './media-keys';
import { Player, type PlayerState } from './player';

const PlayerContext = createContext<Player | undefined>(undefined);

/** How often the sitting is counted, in milliseconds. The clock shows seconds, and none may stay twice as long. */
const COUNT = 250;

/** Holds the one player. It stands above the places, so the sound goes on when the place changes. */
export function PlayerProvider({ children }: { children: ReactNode }) {
  const [player] = useState(() => new Player());
  useEffect(() => {
    void player.load();
    const timer = setInterval(player.count, COUNT);
    const leaveMediaKeys = joinMediaKeys(player);
    return () => {
      leaveMediaKeys();
      clearInterval(timer);
    };
  }, [player]);
  return <PlayerContext value={player}>{children}</PlayerContext>;
}

/** The player, and what is to be shown of it now. */
export function usePlayer(): PlayerState & { player: Player } {
  const player = useThePlayer();
  return { ...useSyncExternalStore(player.subscribe, player.getState), player };
}

/**
 * One part of what is to be shown of the player. Whoever uses it is drawn again only when this part is another one: for
 * a row of a list, and all else that there are hundreds of.
 */
export function usePlayerPart<T>(part: (state: PlayerState) => T): T {
  const player = useThePlayer();
  return useSyncExternalStore(player.subscribe, () => part(player.getState()));
}

/** How many seconds sound has played in this sitting. */
export function usePlayed(): number {
  const player = useThePlayer();
  return useSyncExternalStore(player.subscribe, player.getPlayed);
}

/** The player alone, which is always the same one. */
export function useThePlayer(): Player {
  const player = useContext(PlayerContext);
  if (!player) throw new Error('There is no PlayerProvider above');
  return player;
}

/** Where the current track is, in whole seconds from its start. */
export function usePlace(): number {
  const player = useThePlayer();
  return useSyncExternalStore(player.subscribe, player.getPlace);
}
