import { Control } from './Control';
import styles from './Count.module.css';

const FEWEST = 1;

interface CountProps {
  count: number;
  most: number;
  onChange: (count: number) => void;
  /** What is counted, for a screen reader. */
  'aria-label': string;
}

/** How many tracks to make of one prompt: at least 1. */
export function Count({ count, most, onChange, 'aria-label': label }: CountProps) {
  const step = (name: string, sign: string, next: number) => {
    const possible = next >= FEWEST && next <= most;
    return (
      // Not `disabled`: the last possible press would take the focus away from under the finger.
      <Control
        aria-label={name}
        aria-disabled={!possible}
        className={styles.step}
        onClick={() => {
          if (possible) onChange(next);
        }}
      >
        <span>{sign}</span>
      </Control>
    );
  };
  return (
    <div role="group" aria-label={label} className={styles.count}>
      {step('One fewer', '−', count - 1)}
      <output className={styles.number}>{count}</output>
      {step('One more', '+', count + 1)}
    </div>
  );
}
