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
  /** The name of the track, for a list of many: the button says it. */
  name?: string;
  /** The name of the track, where the button does not say it: it is read out with the question. */
  about?: string;
  onRemove: (track: string) => void;
  size?: Size;
  disabled?: boolean;
  className?: string;
}

/** The first press arms it, the second removes. How long it stays armed: `useTwoSteps`. */
export function NotForMe({ track, name, about = name, onRemove, ...rest }: NotForMeProps) {
  const question = withName('Remove?', about);
  const { armed, button } = useTwoSteps(track, question, onRemove);
  return <NotForMeButton {...rest} {...button} name={name} armed={armed} />;
}

const withName = (words: string, name?: string) =>
  name === undefined ? words : `${words} ${name}`;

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
      aria-label={withName(says, name)}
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
