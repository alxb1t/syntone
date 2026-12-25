import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { HeartIcon, SelectionControl } from '../parts';
import { classes } from '../parts/classes';
import { Control } from '../parts/Control';
import type { Library } from '../player/library';
import { usePlayer } from '../player/PlayerProvider';
import { countOf, isSame, labelOf, type Selection } from '../player/selection';
import { type Cell, gridOf, isArrow, startOf, step } from './grid';
import styles from './Picker.module.css';

interface PickerProps {
  library: Library;
  open: boolean;
  onOpen: (open: boolean) => void;
}

/**
 * The selection control and the picker that drops from it: any change is two clicks. While it is open the arrows,
 * Return and Esc are its own; the other keys stay the player's.
 */
export function Picker({ library, open, onOpen }: PickerProps) {
  const { player } = usePlayer();
  const place = useRef<HTMLDivElement>(null);
  const control = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const elsewhere = ({ target }: Event) => {
      if (!place.current?.contains(target as Node)) onOpen(false);
    };
    window.addEventListener('pointerdown', elsewhere);
    window.addEventListener('focusin', elsewhere);
    return () => {
      window.removeEventListener('pointerdown', elsewhere);
      window.removeEventListener('focusin', elsewhere);
    };
  }, [open, onOpen]);

  /** The focus was in the panel, which goes. */
  const close = () => {
    control.current?.focus();
    onOpen(false);
  };

  return (
    <div
      ref={place}
      className={styles.place}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') close();
      }}
    >
      <SelectionControl
        ref={control}
        label={labelOf(library.selection)}
        count={inWords(countOf(library.tracks, library.selection))}
        open={open}
        aria-haspopup="dialog"
        disabled={library.tracks.length === 0}
        className={styles.control}
        onClick={() => {
          onOpen(!open);
        }}
      />
      {open && (
        <Panel
          library={library}
          onChoose={(selection) => {
            player.choose(selection);
            close();
          }}
        />
      )}
    </div>
  );
}

interface PanelProps {
  library: Library;
  onChoose: (selection: Selection) => void;
}

function Panel({ library, onChoose }: PanelProps) {
  const panel = useRef<HTMLDivElement>(null);
  const { selection, categories, moods } = library;
  const grid = gridOf(library);
  const [start] = useState(() => startOf(grid, selection)?.selection);
  /** The one cell that Tab leads to. The arrows lead to the others. */
  const [at, setAt] = useState(start);
  const isAt = (cell: Cell) => at !== undefined && isSame(cell.selection, at);

  /** The focus is where the arrows are, also when a change of the tracks has drawn the cells anew. */
  const focusOn = (target: Selection | undefined) => {
    const place = grid.flat().findIndex((cell) => target && isSame(cell.selection, target));
    panel.current?.querySelectorAll('button')[place]?.focus();
  };
  useLayoutEffect(() => {
    // With many categories in a low window its end would be out of sight.
    panel.current?.scrollIntoView({ block: 'nearest' });
    focusOn(start);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when it opens
  }, []);

  const onKeyDown = (event: KeyboardEvent) => {
    if (!isArrow(event.key) || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
      return;
    }
    event.preventDefault(); // so that the page does not scroll, and the player does not skip
    const from = grid.flat().find(isAt);
    if (!from) return;
    const { selection } = step(grid, from, event.key);
    setAt(selection);
    focusOn(selection);
  };

  const button = (cell: Cell, name: string) => {
    const isEmpty = cell.count === 0;
    return {
      'aria-label': `${name}, ${inWords(cell.count)}`,
      'aria-pressed': isSame(cell.selection, selection),
      // Not `disabled`, which would lose the focus when the last track of the cell goes.
      'aria-disabled': isEmpty,
      tabIndex: isAt(cell) ? 0 : -1,
      onClick: () => {
        if (!isEmpty) onChoose(cell.selection);
      },
    };
  };

  const [[favourites] = [], ...rows] = grid;
  return (
    <div
      ref={panel}
      role="dialog"
      aria-label="Selection"
      data-surface="solid"
      // A click between the cells leaves the focus in here.
      tabIndex={-1}
      className={styles.panel}
      onKeyDown={onKeyDown}
    >
      {favourites && (
        <Control {...button(favourites, 'Favourites')} className={styles.favourites}>
          <HeartIcon size={18} filled />
          <span>Favourites</span>
          <span className={styles.count}>{favourites.count}</span>
        </Control>
      )}
      <div
        className={classes(styles.grid, categories.length > 5 && styles.low)}
        style={{ gridTemplateColumns: `108px repeat(${String(moods.length + 1)}, 56.5px)` }}
      >
        <span />
        {['Any', ...moods].map((mood) => (
          <span key={mood} className={styles.mood}>
            {mood}
          </span>
        ))}
        {rows.map((cells, i) => {
          const category = categories[i - 1]?.name ?? 'Any';
          const isCurrent = cells.some((cell) => isSame(cell.selection, selection));
          return [
            <span key={category} className={classes(styles.category, isCurrent && styles.current)}>
              {category}
            </span>,
            ...cells.map((cell) => {
              const { mood } = cell.selection;
              return (
                <Control
                  key={`${category}, ${mood ?? 'any mood'}`}
                  {...button(cell, `${category}, ${mood ?? 'any mood'}`)}
                  className={styles.cell}
                >
                  {cell.count}
                </Control>
              );
            }),
          ];
        })}
      </div>
    </div>
  );
}

/** `4 tracks` */
export const inWords = (count: number) => `${String(count)} ${count === 1 ? 'track' : 'tracks'}`;
