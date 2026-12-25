import type { ComponentProps } from 'react';

import { classes } from './classes';
import { Control } from './Control';
import { HeartIcon, NotForMeIcon } from './icons';
import { RoundButton, sized } from './RoundButton';
import styles from './round.module.css';
import { useTwoSteps } from './useTwoSteps';

/** 44 has an edge; 40, in the player bar, and 32, in a table's row, have none. */
const ICON = { 44: 20, 40: 18, 32: 16 };
type Size = keyof typeof ICON;
const look = (size: Size) => (size === 44 ? 'edged' : 'bare');

type Press = Omit<ComponentProps<'button'>, 'children' | 'onChange' | 'onClick'>;

interface LikeProps extends Press {
  liked: boolean;
  onChange: (liked: boolean) => void;
  size?: Size;
}

export function Like({ liked, onChange, size = 44, className, ...rest }: LikeProps) {
  return (
    <RoundButton
      aria-label="Like"
      {...rest}
      aria-pressed={liked}
      size={size}
      look={look(size)}
      className={classes(styles.like, className)}
      onClick={() => {
        onChange(!liked);
      }}
    >
      <HeartIcon size={ICON[size]} filled={liked} />
    </RoundButton>
  );
}

interface NotForMeProps {
  /** The id of the track it would remove. Armed for one track, it never removes the next. */
  track: string;
  /** The name of the track, for a list of many. */
  name?: string;
  onRemove: (track: string) => void;
  size?: Size;
  disabled?: boolean;
  className?: string;
}

/** The first press arms it, the second within 4 seconds removes. */
export function NotForMe({ track, onRemove, ...rest }: NotForMeProps) {
  const { armed, button } = useTwoSteps(track, onRemove);
  return <NotForMeButton {...rest} {...button} armed={armed} />;
}

/** How *not for me* looks. Pages use `NotForMe`; the sample page shows each step by itself. */
export function NotForMeButton({
  armed,
  name,
  size = 44,
  className,
  ...rest
}: ComponentProps<'button'> & { armed: boolean; name?: string; size?: Size }) {
  const says = armed ? 'Remove?' : 'Not for me';
  // One and the same button in both steps, so that it keeps the focus.
  return (
    <Control
      {...rest}
      aria-label={name === undefined ? says : `${says} ${name}`}
      data-armed={armed || undefined}
      style={sized(size)}
      className={classes(
        armed ? styles.armed : classes(styles.round, styles[look(size)]),
        className,
      )}
    >
      <NotForMeIcon size={ICON[size]} />
      {armed && says}
    </Control>
  );
}
