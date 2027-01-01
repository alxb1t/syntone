import type { ReactNode } from 'react';

import styles from './unseen.module.css';

/** Words that only a screen reader gets, for what is drawn beside them. */
export function Unseen({ children }: { children: ReactNode }) {
  return <span className={styles.unseen}>{children}</span>;
}
