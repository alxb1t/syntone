import { useState } from 'react';

import { ChevronIcon } from '../parts';
import styles from './Library.module.css';

interface MenuProps {
  label: string;
  choices: string[];
  chosen: string;
  onChange: (choice: string) => void;
}

/**
 * A select that looks like the text it stands for until the mouse or the focus is on it. Only from then on it is one:
 * a thousand of them take the browser longer than all the rest of the table.
 */
export function Menu({ label, choices, chosen, onChange }: MenuProps) {
  const [reached, setReached] = useState<'by mouse' | 'by focus' | null>(null);
  if (!reached) {
    return (
      <button
        type="button"
        role="combobox"
        aria-label={label}
        aria-expanded="false"
        className={styles.menu}
        // Not `onPointerEnter`: React misses that when the row comes back under a mouse that rests.
        onPointerOver={() => {
          setReached('by mouse');
        }}
        onFocus={() => {
          setReached('by focus');
        }}
      >
        {chosen}
      </button>
    );
  }
  return (
    <>
      <select
        aria-label={label}
        className={styles.menu}
        autoFocus={reached === 'by focus'}
        value={chosen}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      >
        {choices.map((choice) => (
          <option key={choice}>{choice}</option>
        ))}
      </select>
      <ChevronIcon size={12} />
    </>
  );
}
