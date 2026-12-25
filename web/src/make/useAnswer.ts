import { useEffect, useState } from 'react';

interface Answer<T> {
  /** The last one that there was. */
  answer?: T;
  /** The last question came to nothing. It is asked again soon. */
  failed: boolean;
}

const SOON = 5; // seconds

/** What the server answers, once it has, and asked again so many seconds later, if that is said. `tell` takes over what
 * it said since. */
export function useAnswer<T>(ask: () => Promise<T>, every?: number) {
  const [got, setGot] = useState<Answer<T>>({ failed: false });
  useEffect(() => {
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
          if (every) again(every);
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
  }, [ask, every]);
  const tell = (answer: T) => {
    setGot({ answer, failed: false });
  };
  return { ...got, tell };
}
