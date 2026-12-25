import { useEffect, useState } from 'react';

interface Answer<T> {
  answer?: T;
  failed: boolean;
}

/** What the server answers, once it has. `tell` takes over what it said since. */
export function useAnswer<T>(ask: () => Promise<T>) {
  const [got, setGot] = useState<Answer<T>>({ failed: false });
  useEffect(() => {
    let there = true;
    ask().then(
      (answer) => {
        if (there) setGot({ answer, failed: false });
      },
      () => {
        if (there) setGot({ failed: true });
      },
    );
    return () => {
      there = false;
    };
  }, [ask]);
  const tell = (answer: T) => {
    setGot({ answer, failed: false });
  };
  return { ...got, tell };
}
