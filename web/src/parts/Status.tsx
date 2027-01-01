import type { ReactNode } from 'react';

import { classes } from './classes';
import styles from './unseen.module.css';

interface StatusProps {
  /** For what it describes as well. */
  id?: string;
  /** What is read out when it changes, or nothing. */
  children?: ReactNode;
  /** `div` for more than one paragraph, `span` within a link. */
  as?: 'p' | 'div' | 'span';
  /** Only a screen reader gets it. */
  unseen?: boolean;
  className?: string;
}

/**
 * What a screen reader reads out as it changes. Of a status that comes into the page with its words, it often reads
 * nothing: so this one is always in the page, and only what it says comes and goes. Empty, it takes no room, also no gap
 * of a flex box.
 */
export function Status({ id, as: Tag = 'p', unseen = false, className, children }: StatusProps) {
  return (
    <Tag
      id={id}
      role="status"
      className={classes(styles.status, unseen && styles.unseen, className)}
    >
      {children}
    </Tag>
  );
}
