/** Ends after so many milliseconds, or at once when the page is seen or comes online again. */
export function soon(time: number): Promise<void> {
  return new Promise((resolve) => {
    const listening = new AbortController();
    const { signal } = listening;
    const end = () => {
      clearTimeout(timer);
      listening.abort();
      resolve();
    };
    const timer = setTimeout(end, time);
    window.addEventListener('online', end, { signal });
    const onSeen = () => {
      if (!document.hidden) end();
    };
    document.addEventListener('visibilitychange', onSeen, { signal });
  });
}
