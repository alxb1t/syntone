import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';

import { focusPlace } from './focusPlace';

/** When what had the focus went with the page that was left, the next one gets it: `focusPlace`. */
export function usePlaceFocus() {
  const location = useLocation();
  const last = useRef<EventTarget>(null);
  useEffect(() => {
    const onFocus = ({ target }: FocusEvent) => {
      last.current = target;
    };
    window.addEventListener('focusin', onFocus);
    return () => {
      window.removeEventListener('focusin', onFocus);
    };
  }, []);
  useEffect(() => {
    const isGone = last.current instanceof Element && !last.current.isConnected;
    if (isGone && document.activeElement === document.body) {
      focusPlace(document.querySelector('main'));
    }
  }, [location]);
}
