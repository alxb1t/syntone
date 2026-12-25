import type { ComponentProps, ReactNode } from 'react';

import styles from './Chip.module.css';
import { classes } from './classes';
import { Control } from './Control';

/** A fact about a track or a preset, not to be pressed: `Calm`, `72 bpm`; on: `Edited for this run`. */
export function Chip({ on = false, children }: { on?: boolean; children: ReactNode }) {
  return <span className={classes(styles.quiet, on && styles.on)}>{children}</span>;
}

/** One choice of a filter. It may hold an icon before its word. */
export function FilterChip({
  on,
  className,
  ...rest
}: Omit<ComponentProps<'button'>, 'aria-pressed'> & { on: boolean }) {
  return <Control {...rest} aria-pressed={on} className={classes(styles.filter, className)} />;
}
