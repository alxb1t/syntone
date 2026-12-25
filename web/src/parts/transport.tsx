import type { ComponentProps } from 'react';

import { classes } from './classes';
import { NextIcon, PauseIcon, PlayIcon, PreviousIcon } from './icons';
import { RoundButton } from './RoundButton';
import styles from './round.module.css';

type Press = Omit<ComponentProps<'button'>, 'children'>;

const PLAY_ICON = { 72: 32, 48: 22, 44: 20 };
const SKIP_ICON = { 48: 26, 40: 20 };

/** `playing` is what goes on now; the icon and the name say what a press does. */
export function Play({
  playing,
  size = 72,
  className,
  ...rest
}: Press & { playing: boolean; size?: keyof typeof PLAY_ICON }) {
  const Icon = playing ? PauseIcon : PlayIcon;
  return (
    <RoundButton
      aria-label={playing ? 'Pause' : 'Play'}
      {...rest}
      size={size}
      look="edged"
      className={classes(styles.play, className)}
    >
      <Icon size={PLAY_ICON[size]} />
    </RoundButton>
  );
}

type SkipProps = Press & { size?: keyof typeof SKIP_ICON };

export function Previous({ size = 48, className, ...rest }: SkipProps) {
  return (
    <RoundButton
      aria-label="Previous"
      {...rest}
      size={size}
      look="bare"
      className={classes(styles.transport, className)}
    >
      <PreviousIcon size={SKIP_ICON[size]} />
    </RoundButton>
  );
}

export function Next({ size = 48, className, ...rest }: SkipProps) {
  return (
    <RoundButton
      aria-label="Next"
      {...rest}
      size={size}
      look="bare"
      className={classes(styles.transport, className)}
    >
      <NextIcon size={SKIP_ICON[size]} />
    </RoundButton>
  );
}
