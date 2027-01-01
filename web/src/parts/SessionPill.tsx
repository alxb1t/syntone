import { useLayoutEffect, useRef } from 'react';
import { Link } from 'react-router';

import { classes } from './classes';
import control from './control.module.css';
import { CrossIcon, TickIcon } from './icons';
import styles from './SessionPill.module.css';
import { Status } from './Status';

/** Each state differs by its sign and its words, not by its colour alone. */
const STATES = {
  unknown: { sign: <span className={styles.ring} />, words: 'GPU unknown' },
  idle: { sign: <span className={styles.ring} />, words: 'GPU idle' },
  waiting: { sign: <span className={styles.ring} />, words: 'Waiting for a GPU' },
  running: { sign: <span className={styles.dot} />, words: 'GPU running' },
  released: { sign: <TickIcon size={14} />, words: 'GPU released' },
  unconfirmed: { sign: <CrossIcon size={14} />, words: 'Release not confirmed' },
};

type SessionPillProps = {
  /** The GPU is a pretend one. */
  practice?: boolean;
} & (
  | { state: 'idle' | 'waiting' | 'unconfirmed'; detail?: string }
  /** `6:14 · $0.02 of $0.25`, `$0.04 spent`, `no answer yet` */
  | { state: 'running' | 'released' | 'unknown'; detail: string }
);

/** What the server last confirmed about the GPU, or that nothing is known of it. Seen from every place, it leads to
 * Make. */
export function SessionPill({ state, detail, practice = false }: SessionPillProps) {
  const { sign, words } = STATES[state];
  const said = detail ?? (state === 'unconfirmed' ? undefined : 'nothing rented');
  const isAlert = state === 'unconfirmed';
  const link = useRef<HTMLAnchorElement>(null);
  const hasFocus = useRef(false);
  // It is another element as an alert, and the one before took the focus with it.
  useLayoutEffect(() => {
    if (hasFocus.current) link.current?.focus();
  }, [isAlert]);
  const pill = (
    <Link
      ref={link}
      to="/make"
      className={classes(control.control, styles.pill, styles[state])}
      onFocus={() => {
        hasFocus.current = true;
      }}
      onBlur={() => {
        hasFocus.current = false; // React does not tell of it when the element goes
      }}
    >
      {practice && <span className={styles.practice}>PRACTICE</span>}{' '}
      <span aria-hidden="true" className={styles.sign}>
        {sign}
      </span>{' '}
      <span>{words}</span>{' '}
      {said && (
        // It has a clock, which would be read out every other second.
        <span aria-live="off" className={styles.detail}>
          {said}
        </span>
      )}
    </Link>
  );
  return (
    <>
      <Status as="div">{isAlert ? null : pill}</Status>
      {/* An alert is a new element: a screen reader reads those out as they appear. */}
      {isAlert && <div role="alert">{pill}</div>}
    </>
  );
}
