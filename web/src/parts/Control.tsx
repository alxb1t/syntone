import type { ComponentProps } from 'react';

import { classes } from './classes';
import styles from './control.module.css';

/** What every button of the app is made of: the states of the design, and no form sent by accident. */
export function Control({ className, ...rest }: ComponentProps<'button'>) {
  return <button type="button" {...rest} className={classes(styles.control, className)} />;
}
