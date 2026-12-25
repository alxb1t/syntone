import type { ComponentProps, CSSProperties } from 'react';

import { classes } from './classes';
import { Control } from './Control';
import styles from './round.module.css';

type RoundButtonProps = Omit<ComponentProps<'button'>, 'aria-label'> & {
  /** An icon says nothing to a screen reader, so its button has a name. */
  'aria-label': string;
  size: number;
  /** `bare` has no edge and no fill at rest. */
  look: 'edged' | 'bare';
};

/** A round button with an icon in it, for a page that needs another one than those of the design. */
export function RoundButton({ size, look, className, ...rest }: RoundButtonProps) {
  return (
    <Control
      {...rest}
      style={sized(size)}
      className={classes(styles.round, styles[look], className)}
    />
  );
}

export const sized = (size: number) => ({ '--size': `${String(size)}px` }) as CSSProperties;
