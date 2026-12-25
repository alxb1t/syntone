import { type FocusEvent, useEffect, useRef } from 'react';

/**
 * For a page that changes by itself: when what has the focus is taken away, its heading gets it, so that a keyboard or a
 * screen reader goes on from there and not from the top of the browser's window.
 */
export function useKeptFocus() {
  const page = useRef<HTMLElement>(null);
  const last = useRef<Element>(null);
  useEffect(() => {
    if (last.current?.isConnected === false && document.activeElement === document.body) {
      page.current?.querySelector<HTMLElement>('h1')?.focus();
    }
  });
  const onFocus = (event: FocusEvent) => {
    last.current = event.target;
  };
  return { ref: page, onFocus };
}
