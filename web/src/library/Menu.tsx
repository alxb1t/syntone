import { type KeyboardEvent, useState } from 'react';

import { ChevronIcon } from '../parts';
import styles from './Library.module.css';

interface MenuProps {
  label: string;
  choices: string[];
  chosen: string;
  /** Only the text, which nothing can be done with. It stays the same one when this changes. */
  isPlain?: boolean;
  onChange: (choice: string) => void;
}

/**
 * A select that looks like the text it stands for until the mouse or the focus is on it. Only from then on it is one:
 * a hundred of them take the browser longer than all the rest of the table.
 *
 * On some systems a key chooses while the list is closed. Here none does, so that no track is changed by the way: Up and
 * Down open the list, and the player's keys are the player's. The open list has the keys to itself.
 */
export function Menu({ label, choices, chosen, isPlain, onChange }: MenuProps) {
  const [reached, setReached] = useState<'by mouse' | 'by focus' | null>(null);
  if (isPlain && reached) setReached(null);
  if (!reached) {
    const control = {
      role: 'combobox',
      tabIndex: 0,
      'aria-label': label,
      'aria-expanded': false,
      // Not `onPointerEnter`: React misses that when the row comes back under a mouse that rests.
      onPointerOver: () => {
        setReached('by mouse');
      },
      onFocus: () => {
        setReached('by focus');
      },
    };
    return (
      <span className={styles.menu} {...(!isPlain && control)}>
        {chosen}
      </span>
    );
  }
  return (
    <>
      <select
        aria-label={label}
        className={styles.menu}
        autoFocus={reached === 'by focus'}
        value={chosen}
        data-opens-only // for the player's keys
        onKeyDown={openList}
        // eslint-disable-next-line @typescript-eslint/no-deprecated -- a letter chooses by this event, and is the player's by the other
        onKeyPress={(event) => {
          if (event.key !== ' ' && event.key !== 'Enter') event.preventDefault();
        }}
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

function openList(event: KeyboardEvent<HTMLSelectElement>) {
  if (/^(Home|End|Page.*)$/.test(event.key)) event.preventDefault();
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
  if (!('showPicker' in event.currentTarget)) return; // Safari, which opens it by these itself
  event.preventDefault();
  event.currentTarget.showPicker();
}
