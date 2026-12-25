import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { getNews, type News } from './api';
import { SessionContext } from './useSession';

const EVERY = 2000; // milliseconds

/** Reads the session from the server every 2 seconds, for the pill on every page and for Make. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [news, setNews] = useState<News | null>(null);
  const questions = useRef(0);
  const newest = useRef(0); // the question whose answer is shown

  const tell = useCallback((news: News) => {
    newest.current = ++questions.current;
    setNews(news);
  }, []);

  const read = useCallback(() => {
    const question = ++questions.current;
    return getNews().then(
      (news) => {
        // An answer that was overtaken, by a later one or by what a press has changed, is old.
        if (question < newest.current) return;
        newest.current = question;
        setNews(news);
      },
      () => undefined, // The server is not there: what it last confirmed stays.
    );
  }, []);

  useEffect(() => {
    void read();
    const timer = setInterval(() => void read(), EVERY);
    return () => {
      clearInterval(timer);
    };
  }, [read]);

  const value = useMemo(() => ({ news, tell, read }), [news, tell, read]);
  return <SessionContext value={value}>{children}</SessionContext>;
}
