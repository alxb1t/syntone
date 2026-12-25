import { useEffect } from 'react';

import { isForThePage, isPressBySpace, useReached } from '../player/keys';
import type { Judging } from './judging';

const ACTIONS: Partial<Record<string, (judging: Judging) => void>> = {
  l: ({ judge }) => {
    judge('liked');
  },
  k: ({ judge }) => {
    judge('kept');
  },
  x: ({ judge }) => {
    judge('not for me');
  },
  z: ({ takeBack }) => {
    takeBack();
  },
  n: ({ toNextNew }) => {
    toNextNew();
  },
};

/**
 * The keys of the audition: spec.md, section 6.5. Those that the player has too, `L` and Space, are the audition's here;
 * Space only while there is a track that `toggle` can play.
 */
export function useAuditionKeys(judging: Judging, toggle: () => void) {
  const reached = useReached();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const hasTrack = judging.getState().audition.current !== undefined;
      const action = event.key === ' ' ? hasTrack && toggle : ACTIONS[event.key.toLowerCase()]; // with Caps Lock too
      if (!action || !isForThePage(event) || isPressBySpace(event, reached)) return;
      event.preventDefault(); // the player leaves it alone then
      if (!event.repeat) action(judging);
    };
    // On its way down, so before the player, whichever of the two listens first.
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, [judging, toggle, reached]);
}
