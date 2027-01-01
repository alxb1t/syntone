import { createContext, use } from 'react';

import type { News } from './api';

interface SessionNews {
  /** What the server last said; nothing until its first answer. */
  news: News | null;
  /** Why the last question came to nothing, as a sentence: what is wrong with the library, or that Syntone was quit,
   * perhaps. Null while the news come. */
  trouble: string | null;
  /** Take over what the server answered to a press. */
  tell: (news: News) => void;
  /** Ask the server now, not only at the next turn. */
  read: () => Promise<void>;
}

export const SessionContext = createContext<SessionNews>({
  news: null,
  trouble: null,
  tell: () => undefined,
  read: () => Promise.resolve(),
});

export const useSession = () => use(SessionContext);
