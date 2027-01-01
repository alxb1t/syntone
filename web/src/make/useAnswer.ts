import { useEffect, useState } from 'react';

interface Answer<T> {
  /** The last one that there was. */
  answer?: T;
  /** The last question came to nothing. It is asked again soon. */
  failed: boolean;
}

export const SOON = 5; // seconds

/** What the server answers, once it has. It is asked again so many seconds later as `next` says to that answer, if at
 * all. `tell` takes over what it said since. While there is nothing to ask, it is not. */
export function useAnswer<T>(ask: (() => Promise<T>) | null, next?: (answer: T) => number) {
  const [got, setGot] = useState<Answer<T>>({ failed: false });
  useEffect(() => {
    if (!ask) return;
    let there = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const again = (seconds: number) => {
      timer = setTimeout(read, seconds * 1000);
    };
    const read = () => {
      ask().then(
        (answer) => {
          if (!there) return;
          setGot({ answer, failed: false });
          if (next) again(next(answer));
        },
        () => {
          if (!there) return;
          setGot(({ answer }) => ({ answer, failed: true }));
          again(SOON);
        },
      );
    };
    read();
    return () => {
      there = false;
      clearTimeout(timer);
    };
  }, [ask, next]);
  const tell = (answer: T) => {
    setGot({ answer, failed: false });
  };
  return { ...got, tell };
}
