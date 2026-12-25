import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';

import { Player, type PlayerState } from './player';

const PlayerContext = createContext<Player | undefined>(undefined);

/** Holds the one player. It stands above the places, so the sound goes on when the place changes. */
export function PlayerProvider({ children }: { children: ReactNode }) {
  const [player] = useState(() => new Player());
  useEffect(() => {
    void player.load();
  }, [player]);
  return <PlayerContext value={player}>{children}</PlayerContext>;
}

/** The player, and what is to be shown of it now. */
export function usePlayer(): PlayerState & { player: Player } {
  const player = useContext(PlayerContext);
  if (!player) throw new Error('There is no PlayerProvider above');
  return { ...useSyncExternalStore(player.subscribe, player.getState), player };
}
