import type { ReactNode } from 'react';

import styles from './marks.module.css';

/** A track that was not judged yet. */
export function NewTag() {
  return <span className={styles.new}>NEW</span>;
}

/** The key that does the same as the button it stands in. Audition only. */
export function KeyCap({ children }: { children: ReactNode }) {
  return <kbd className={styles.key}>{children}</kbd>;
}
