import { type FocusEvent, useEffect, useRef } from 'react';

import { focusPlace } from './focusPlace';

/**
 * For a page that changes by itself: when what has the focus is taken away, its heading gets it, or the page while
 * it has none, so that a keyboard or a screen reader goes on from there and not from the top of the browser's window.
 */
export function useKeptFocus() {
  const page = useRef<HTMLElement>(null);
  const last = useRef<Element>(null);
  useEffect(() => {
    if (last.current?.isConnected === false && document.activeElement === document.body) {
      focusPlace(page.current);
    }
  });
  const onFocus = (event: FocusEvent) => {
    last.current = event.target;
  };
  return { ref: page, onFocus };
}
