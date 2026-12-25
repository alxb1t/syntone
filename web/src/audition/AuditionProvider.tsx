import {
  createContext,
  type ReactNode,
  use,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';

import { usePlace, usePlayer } from '../player/PlayerProvider';
import { useSession } from '../session/useSession';
import { getAudition, saveVerdict } from './api';
import { Judging, type JudgingState } from './judging';

const AuditionContext = createContext<Judging | undefined>(undefined);

/** Holds the one audition. It stands above the places, so that what can be taken back stays when the place changes. */
export function AuditionProvider({ children }: { children: ReactNode }) {
  const { player } = usePlayer();
  const { read } = useSession();
  const [judging] = useState(
    () =>
      new Judging(
        { read: getAudition, save: saveVerdict },
        (id) => {
          if (id !== undefined) player.forgetNotSaved(id);
          void player.readAgain();
          void read(); // the pill goes by what is new
        },
        player,
      ),
  );
  useEffect(() => {
    window.addEventListener('pagehide', judging.sendWaiting);
    return () => {
      window.removeEventListener('pagehide', judging.sendWaiting);
    };
  }, [judging]);
  return <AuditionContext value={judging}>{children}</AuditionContext>;
}

/** The audition, and what is to be shown of it now. */
export function useAudition(): JudgingState & { judging: Judging } {
  const judging = use(AuditionContext);
  if (!judging) throw new Error('There is no AuditionProvider above');
  return { ...useSyncExternalStore(judging.subscribe, judging.getState), judging };
}

/** Whether the current track plays, and what Play and Pause do on the page. */
export function useHearing() {
  const { player, isAudition, playing } = usePlayer();
  const { judging } = useAudition();
  if (!isAudition) return { isPlaying: false, toggle: judging.hear };
  return { isPlaying: playing, toggle: playing ? player.pause : player.play };
}

/** Where the current track is, in whole seconds, or where it will start. */
export function useAuditionPlace(): number {
  const { isAudition } = usePlayer();
  const { from } = useAudition();
  const place = usePlace();
  return isAudition ? place : from;
}
