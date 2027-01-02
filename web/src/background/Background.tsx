import { useEffect, useRef, useState } from 'react';

import { classes } from '../parts/classes';
import { useReduceMotion } from '../parts/useReduceMotion';
import { useSeen } from '../parts/useSeen';
import { backdrop } from './backdrop';
import styles from './Background.module.css';
import { sway } from './sway';

/**
 * How many pictures there may be at once. Each lies over the ones before it until it is wholly there. After more
 * presses of Next than that, the picture of the last track comes when the first of the fades is over.
 */
const MOST = 3;

interface Shown {
  /** The track. Without one there are only the rings. */
  id: string | undefined;
  /** The one of its category. */
  hue: number;
}

interface BackgroundProps extends Shown {
  playing: boolean;
  /** Under the open picker. */
  dark: boolean;
}

/** The drawn picture of the track that plays. It fills the place it stands in. */
export function Background({ id, hue, playing, dark }: BackgroundProps) {
  const [pictures, setPictures] = useState([{ key: 0, id, hue }]);
  const cuts = useReduceMotion();
  const isSeen = useSeen();
  const ref = useRef<HTMLDivElement>(null);
  const top = pictures.at(-1);
  if (top) {
    const isOther = top.id !== id;
    const next = { key: isOther ? top.key + 1 : top.key, id, hue };
    if (cuts && (isOther || pictures.length > 1)) {
      setPictures([next]);
    } else if (!isOther) {
      // In another category it is the same picture, in the other hue.
      if (top.hue !== hue) setPictures([...pictures.slice(0, -1), next]);
    } else if (pictures.length < MOST) {
      setPictures([...pictures, next]);
    }
  }
  const hasFields = pictures.some(({ id }) => id !== undefined);
  const moves = playing && isSeen && hasFields && !cuts;
  useEffect(() => (moves && ref.current ? sway(ref.current) : undefined), [moves]);
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className={classes(styles.background, !playing && styles.paused)}
    >
      {pictures.map(({ key, id, hue }) => (
        <div
          key={key}
          className={styles.picture}
          onAnimationEnd={() => {
            // It is wholly there, so those under it are not seen.
            setPictures((pictures) => pictures.filter((other) => other.key >= key));
          }}
        >
          <Picture id={id} hue={hue} />
        </div>
      ))}
      <div className={classes(styles.scrim, dark && styles.dark)} />
    </div>
  );
}

function Picture({ id, hue }: Shown) {
  // 100 makes the sizes vmin, as in the frame.
  const { fields, rings, ringCentre } = backdrop(id, hue, 100);
  return (
    <>
      {fields.map(({ x, y, w, h, rot, L, C, H, alpha, tx, ty, px, py }, i) => {
        const colour = `${String(L)} ${String(C)} ${String(H)}`;
        return (
          <div
            key={i}
            className={styles.field}
            style={{
              left: `${String(x)}%`,
              top: `${String(y)}%`,
              width: `${String(w)}vmin`,
              height: `${String(h)}vmin`,
              animationDuration: `${String(tx)}s, ${String(ty)}s`,
              animationDelay: `${String(-px * tx)}s, ${String(-py * ty)}s`,
            }}
          >
            <div
              style={{
                transform: `rotate(${String(rot)}deg)`,
                background: `radial-gradient(closest-side, oklch(${colour} / ${String(alpha)}), oklch(${colour} / 0))`,
              }}
            />
          </div>
        );
      })}
      {rings.map((diameter) => (
        <div
          key={diameter}
          className={styles.ring}
          style={{
            left: `${String(ringCentre.x)}%`,
            top: `${String(ringCentre.y)}%`,
            width: `${String(diameter)}vmin`,
          }}
        />
      ))}
    </>
  );
}
