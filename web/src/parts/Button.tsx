import type { ComponentProps } from 'react';

import styles from './Button.module.css';
import { classes } from './classes';
import { Control } from './Control';

interface ButtonProps extends ComponentProps<'button'> {
  /** `primary`: one per screen at most. `danger`: the secondary one that stops or removes. */
  kind: 'primary' | 'secondary' | 'danger' | 'small';
}

export function Button({ kind, className, ...rest }: ButtonProps) {
  return <Control {...rest} className={classes(styles[kind], className)} />;
}
