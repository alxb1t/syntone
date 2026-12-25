import { Button, useTwoSteps } from '../parts';
import styles from './Make.module.css';

interface TwoStepsProps {
  /** `Remove`; armed it asks `Remove?`. */
  word: string;
  /** The name of what it takes away. */
  subject: string;
  onSecond: () => void;
  disabled?: boolean;
}

/** Takes a card away: the first press arms it, the second within 4 seconds does it. */
export function TwoSteps({ word, subject, onSecond, disabled }: TwoStepsProps) {
  const { armed, button } = useTwoSteps(subject, onSecond);
  const says = armed ? `${word}?` : word;
  return (
    <Button
      kind="small"
      {...button}
      disabled={disabled}
      aria-label={`${says} ${subject}`}
      className={armed ? styles.armed : styles.away}
    >
      {says}
    </Button>
  );
}
