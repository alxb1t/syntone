import { createContext, type ReactNode, use, useState, useSyncExternalStore } from 'react';

import { usePlayer } from '../player/PlayerProvider';
import { getAudition, saveVerdict } from './api';
import { Judging, type JudgingState } from './judging';

const AuditionContext = createContext<Judging | undefined>(undefined);

/** Holds the one audition. It stands above the places, so that what can be taken back stays when the place changes. */
export function AuditionProvider({ children }: { children: ReactNode }) {
  const { player } = usePlayer();
  const [judging] = useState(
    () =>
      new Judging({ read: getAudition, save: saveVerdict }, () => {
        void player.readAgain();
      }),
  );
  return <AuditionContext value={judging}>{children}</AuditionContext>;
}

/** The audition, and what is to be shown of it now. */
export function useAudition(): JudgingState & { judging: Judging } {
  const judging = use(AuditionContext);
  if (!judging) throw new Error('There is no AuditionProvider above');
  return { ...useSyncExternalStore(judging.subscribe, judging.getState), judging };
}
