import type { ComponentProps } from 'react';

import { classes } from './classes';
import { NextIcon, PauseIcon, PlayIcon, PreviousIcon } from './icons';
import { RoundButton } from './RoundButton';
import styles from './round.module.css';

type Press = Omit<ComponentProps<'button'>, 'children'>;

/** 32 is the one in a row of tracks: it has no edge, and is in accent while its track plays. */
const PLAY_ICON = { 72: 32, 48: 22, 44: 20, 32: 16 };
const SKIP_ICON = { 48: 26, 40: 20 };

/** `playing` is what goes on now; the icon and the name say what a press does. */
export function Play({
  playing,
  size = 72,
  className,
  ...rest
}: Press & { playing: boolean; size?: keyof typeof PLAY_ICON }) {
  const Icon = playing ? PauseIcon : PlayIcon;
  const inRow = size === 32;
  return (
    <RoundButton
      aria-label={playing ? 'Pause' : 'Play'}
      {...rest}
      size={size}
      look={inRow ? 'bare' : 'edged'}
      className={classes(inRow ? playing && styles.playing : styles.play, className)}
    >
      <Icon size={PLAY_ICON[size]} />
    </RoundButton>
  );
}

type SkipProps = Press & { size?: keyof typeof SKIP_ICON };

export function Previous(props: SkipProps) {
  return <Skip aria-label="Previous" {...props} Icon={PreviousIcon} />;
}

export function Next(props: SkipProps) {
  return <Skip aria-label="Next" {...props} Icon={NextIcon} />;
}

function Skip({
  Icon,
  size = 48,
  className,
  ...rest
}: SkipProps & { 'aria-label': string; Icon: typeof NextIcon }) {
  return (
    <RoundButton {...rest} size={size} look="bare" className={classes(styles.transport, className)}>
      <Icon size={SKIP_ICON[size]} />
    </RoundButton>
  );
}
