import { useState } from 'react';

import { type News, Refused } from './api';
import { useSession } from './useSession';

/**
 * A button that asks something of the server, and what became of its last press. Two that ask the same in two ways share
 * it, and tell with the press which one it was.
 */
export function usePress<Which extends unknown[] = []>(ask: (...which: Which) => Promise<News>) {
  const { tell } = useSession();
  const [state, setState] = useState<'asking' | 'asked' | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const press = async (...which: Which) => {
    setState('asking');
    setFailed(null);
    try {
      tell(await ask(...which));
      setState('asked');
    } catch (wrong) {
      setState(null);
      const refused = wrong instanceof Refused;
      setFailed(refused ? wrong.message : 'Syntone did not answer. Press it again.');
    }
  };
  return { state, failed, press: (...which: Which) => void press(...which) };
}
