import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';

/**
 * When what had the focus went with the page that was left, the heading of the next one gets it, or that whole place
 * while it has no heading.
 */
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
      const place = document.querySelector('main');
      const heading = place?.querySelector('h1');
      // Only now. Else each click beside a control would lead the focus there.
      if (!heading) place?.setAttribute('tabindex', '-1');
      (heading ?? place)?.focus();
    }
  }, [location]);
}
