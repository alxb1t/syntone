import { useState } from 'react';

import { Chip } from '../parts';
import { useReduceMotion } from '../parts/useReduceMotion';
import type { Track } from '../player/library';
import styles from './TrackName.module.css';

/**
 * The name and the chips of the current track. When another one comes they fade into its own, in `fade` seconds, as the
 * sound does. A third one takes the place of the first, which goes at once.
 */
export function TrackName({ track, fade }: { track: Track | undefined; fade: number }) {
  const [shown, setShown] = useState([{ key: 0, track, fade: 0 }]);
  const cuts = useReduceMotion();
  const now = shown.at(-1);
  if (now) {
    const isOther = now.track?.id !== track?.id;
    const next = isOther ? { key: now.key + 1, track, fade } : now;
    if (cuts) {
      if (isOther || shown.length > 1) setShown([next]);
    } else if (isOther) {
      setShown([now, next]);
    }
  }
  return (
    <div className={styles.place}>
      {shown.map((one) =>
        one === now ? (
          <div
            key={one.key}
            className={styles.now}
            style={lasts(one)}
            onAnimationEnd={() => {
              // It is wholly there, and the one before is gone.
              setShown((shown) => shown.filter(({ key }) => key >= one.key));
            }}
          >
            <div>
              <h1 className={styles.name}>{track?.name}</h1>
              <Chips track={track} />
            </div>
          </div>
        ) : (
          <div key={one.key} aria-hidden="true" className={styles.before} style={lasts(one)}>
            <div style={now && lasts(now)}>
              <div className={styles.name}>{one.track?.name}</div>
              <Chips track={one.track} />
            </div>
          </div>
        ),
      )}
    </div>
  );
}

const lasts = ({ fade }: { fade: number }) => ({ animationDuration: `${String(fade)}s` });

function Chips({ track }: { track: Track | undefined }) {
  return (
    <div className={styles.chips}>
      {track && (
        <>
          <Chip>{track.category}</Chip>
          <Chip>{track.mood}</Chip>
        </>
      )}
    </div>
  );
}
