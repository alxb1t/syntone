import type { ComponentProps } from 'react';

import { classes } from './classes';
import styles from './Field.module.css';

export function Field({ className, ...rest }: ComponentProps<'input'>) {
  return <input type="text" {...rest} className={classes(styles.field, className)} />;
}
