import { useEffect, useRef, useState } from 'react';

import { clock } from '../session/words';
import { classes } from './classes';
import styles from './ScrubBar.module.css';

interface ScrubBarProps {
  /** Its id: a drag is over when another track comes. */
  track: string;
  name: string;
  /** Where the track is, in seconds. */
  place: number;
  /** In seconds. */
  length: number;
  onSeek: (place: number) => void;
  className?: string;
}

/** So long the thumb has to rest before the track goes there, in milliseconds: a drag is a hundred places. */
const REST = 150;

/** Where a track is, and the way to another place in it. */
export function ScrubBar({ track, name, place, length, onSeek, className }: ScrubBarProps) {
  /** The place of the thumb, while the track is not there yet. */
  const [held, setHeld] = useState<{ track: string; place: number }>();
  const rest = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      clearTimeout(rest.current);
    },
    [track],
  );

  if (held && held.track !== track) setHeld(undefined); // it is drawn again at once, without it

  const shown = held?.place ?? place;
  return (
    <div className={classes(styles.scrub, className)}>
      <span className={styles.place}>{clock(shown)}</span>
      <input
        type="range"
        aria-label={`Position in ${name}`}
        aria-valuetext={`${clock(shown)} of ${clock(length)}`}
        min={0}
        max={Math.floor(length)}
        value={shown}
        onChange={({ target }) => {
          const place = target.valueAsNumber;
          setHeld({ track, place });
          clearTimeout(rest.current);
          rest.current = setTimeout(() => {
            setHeld(undefined);
            onSeek(place);
          }, REST);
        }}
      />
      <span>{clock(length)}</span>
    </div>
  );
}
