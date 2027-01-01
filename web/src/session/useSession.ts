import { createContext, use } from 'react';

import type { News } from './api';

interface SessionNews {
  /** What the server last said; nothing until its first answer. */
  news: News | null;
  /** It did not answer the last question: it was quit, perhaps. */
  lost: boolean;
  /** Take over what the server answered to a press. */
  tell: (news: News) => void;
  /** Ask the server now, not only at the next turn. */
  read: () => Promise<void>;
}

export const SessionContext = createContext<SessionNews>({
  news: null,
  lost: false,
  tell: () => undefined,
  read: () => Promise.resolve(),
});

export const useSession = () => use(SessionContext);

/** The most that a session can be asked for, as the server names it. Until it has, that is nothing. */
export const useMost = () => useSession().news?.most ?? { amount: 0, tracks: 0 };
