import { useSyncExternalStore } from 'react';

const query = () => matchMedia('(prefers-reduced-motion: reduce)');

const subscribe = (changed: () => void) => {
  const setting = query();
  setting.addEventListener('change', changed);
  return () => {
    setting.removeEventListener('change', changed);
  };
};

/**
 * Whether the system asks for as little motion as can be, also when that changes. For what CSS cannot do by itself: a
 * part that waits for the end of a fade is not told of one that takes no time, not each time.
 */
export function useReduceMotion(): boolean {
  return useSyncExternalStore(subscribe, () => query().matches);
}
