import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { getNews, type News } from './api';
import { SessionContext } from './useSession';

const EVERY = 2000; // milliseconds

/** Reads the session from the server every 2 seconds, for the pill on every page and for Make. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [news, setNews] = useState<News | null>(null);
  const [lost, setLost] = useState(false);
  const questions = useRef(0);
  const newest = useRef(0); // the question whose answer is shown

  const tell = useCallback((news: News) => {
    newest.current = ++questions.current;
    setNews(news);
    setLost(false);
  }, []);

  const read = useCallback(() => {
    const question = ++questions.current;
    return getNews().then(
      (news) => {
        // An answer that was overtaken, by a later one or by what a press has changed, is old.
        if (question < newest.current) return;
        newest.current = question;
        setNews(news);
        setLost(false);
      },
      () => {
        // What it last confirmed stays.
        if (question >= newest.current) setLost(true);
      },
    );
  }, []);

  useEffect(() => {
    void read();
    const timer = setInterval(() => void read(), EVERY);
    return () => {
      clearInterval(timer);
    };
  }, [read]);

  const value = useMemo(() => ({ news, lost, tell, read }), [news, lost, tell, read]);
  return <SessionContext value={value}>{children}</SessionContext>;
}
