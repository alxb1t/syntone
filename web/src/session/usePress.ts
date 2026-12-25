import { useState } from 'react';

import type { News } from './api';
import { useSession } from './useSession';

/** A button that asks something of the server, and what became of its last press. */
export function usePress(ask: () => Promise<News>) {
  const { tell } = useSession();
  const [state, setState] = useState<'asking' | 'asked' | 'failed' | null>(null);
  const press = async () => {
    setState('asking');
    try {
      tell(await ask());
      setState('asked');
    } catch {
      setState('failed');
    }
  };
  return { state, press: () => void press() };
}
