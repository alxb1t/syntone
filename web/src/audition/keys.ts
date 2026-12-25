import { useEffect } from 'react';

import { isForThePage } from '../player/keys';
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

/** The keys of the audition: spec.md, section 6.5. One that the player has too, `L`, is the audition's here. */
export function useAuditionKeys(judging: Judging) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const action = ACTIONS[event.key.toLowerCase()]; // with Caps Lock too
      if (!action || !isForThePage(event)) return;
      event.preventDefault(); // the player leaves it alone then
      if (!event.repeat) action(judging);
    };
    // On its way down, so before the player, whichever of the two listens first.
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, [judging]);
}
