import { Button, useTwoSteps } from '../parts';
import styles from './Make.module.css';

interface TwoStepsProps {
  /** `Remove`; armed it asks `Remove?`. */
  word: string;
  /** The name of what it takes away. */
  subject: string;
  onSecond: () => void;
}

/** Takes a card away: the first press arms it, the second does it. */
export function TwoSteps({ word, subject, onSecond }: TwoStepsProps) {
  const question = `${word}?`;
  const { armed, button } = useTwoSteps(subject, `${question} ${subject}`, onSecond);
  const says = armed ? question : word;
  return (
    <Button
      kind="small"
      {...button}
      aria-label={`${says} ${subject}`}
      className={armed ? styles.armed : styles.away}
    >
      {says}
    </Button>
  );
}
