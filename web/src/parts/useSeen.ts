import { useSyncExternalStore } from 'react';

const subscribe = (changed: () => void) => {
  document.addEventListener('visibilitychange', changed);
  return () => {
    document.removeEventListener('visibilitychange', changed);
  };
};

/** Whether the page can be seen: it is not in another tab, minimised or wholly covered. */
export function useSeen(): boolean {
  return useSyncExternalStore(subscribe, () => !document.hidden);
}
