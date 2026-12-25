import type { ComponentProps } from 'react';

import { classes } from './classes';
import styles from './Field.module.css';

interface FieldProps extends ComponentProps<'input'> {
  /** It differs from what is saved, for this run only. */
  edited?: boolean;
}

export function Field({ edited = false, className, ...rest }: FieldProps) {
  return (
    <input
      type="text"
      {...rest}
      className={classes(styles.field, edited && styles.edited, className)}
    />
  );
}
