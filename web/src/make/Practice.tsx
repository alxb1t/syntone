import { useEffect, useState } from 'react';

import { choosePractice, getPractice, type Practice as Plays, whyNot } from '../session/api';
import styles from './Make.module.css';

/** In practice mode only: what the pretend GPU will play in the next session. */
export function Practice() {
  const [plays, setPlays] = useState<Plays | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const take = (answer: Promise<Plays>, before: Plays | null = null) => {
    answer.then(
      (plays) => {
        setPlays(plays);
        setFailed(null);
      },
      (wrong: unknown) => {
        setPlays(before);
        setFailed(whyNot(wrong));
      },
    );
  };
  useEffect(() => {
    take(getPractice());
  }, []);

  return (
    <fieldset className={styles.practice}>
      <legend>Practice</legend>
      <p>The GPU is a pretend one and costs nothing. What will happen:</p>
      {plays?.scenarios.map(({ name }) => (
        <label key={name}>
          <input
            type="radio"
            name="scenario"
            checked={name === plays.chosen}
            onChange={() => {
              setPlays({ ...plays, chosen: name });
              take(choosePractice(name), plays);
            }}
          />
          {name}
        </label>
      ))}
      <p aria-live="polite">{plays?.scenarios.find(({ name }) => name === plays.chosen)?.says}</p>
      {failed && <p role="alert">{failed}</p>}
    </fieldset>
  );
}
