import type { ComponentProps } from 'react';

import { classes } from './classes';
import { Control } from './Control';
import { ChevronIcon } from './icons';
import styles from './SelectionControl.module.css';

interface SelectionControlProps extends Omit<ComponentProps<'button'>, 'children'> {
  /** `Cinematic · Calm` */
  label: string;
  /** `4 tracks` */
  count: string;
  /** Whether the picker it opens is there. */
  open: boolean;
}

export function SelectionControl({
  label,
  count,
  open,
  className,
  ...rest
}: SelectionControlProps) {
  return (
    <Control {...rest} aria-expanded={open} className={classes(styles.selection, className)}>
      <span className={styles.label}>{label}</span> <span className={styles.count}>{count}</span>
      <ChevronIcon size={16} />
    </Control>
  );
}
