import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { getNews, type News, Refused, type Release, whyUnread } from './api';
import { SessionContext } from './useSession';

const EVERY = 2000; // milliseconds

/** Reads the session from the server every 2 seconds, for the pill on every page and for Make. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [news, setNews] = useState<News | null>(null);
  const [release, setRelease] = useState<Release | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const questions = useRef(0);
  const newest = useRef(0); // the question whose answer is shown

  const take = useCallback((news: News) => {
    setNews(news);
    setRelease(news.release);
    setTrouble(null);
  }, []);

  const tell = useCallback(
    (news: News) => {
      newest.current = ++questions.current;
      take(news);
    },
    [take],
  );

  const read = useCallback(() => {
    const question = ++questions.current;
    return getNews().then(
      (news) => {
        // An answer that was overtaken, by a later one or by what a press has changed, is old.
        if (question < newest.current) return;
        newest.current = question;
        take(news);
      },
      (wrong: unknown) => {
        if (question < newest.current) return;
        // What it last confirmed stays, but for what it says of the GPU all the same.
        setTrouble(whyUnread(wrong));
        if (wrong instanceof Refused && wrong.release) {
          newest.current = question;
          setRelease(wrong.release);
        }
      },
    );
  }, [take]);

  useEffect(() => {
    void read();
    const timer = setInterval(() => void read(), EVERY);
    return () => {
      clearInterval(timer);
    };
  }, [read]);

  const value = useMemo(
    () => ({ news, release, trouble, tell, read }),
    [news, release, trouble, tell, read],
  );
  return <SessionContext value={value}>{children}</SessionContext>;
}
