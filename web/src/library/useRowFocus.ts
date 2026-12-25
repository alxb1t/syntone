import { type FocusEvent, type KeyboardEvent, useEffect, useLayoutEffect, useRef } from 'react';

import { hasModifier } from '../player/keys';

/** Where a control stands in its table. */
interface Place {
  body: HTMLTableSectionElement;
  row: HTMLTableRowElement;
  /** Of the row, among the others. */
  index: number;
  /** Of its cell in the row, and of the control among those of the cell. */
  cell: number;
  nth: number;
}

/**
 * For a page with tables: Up and Down lead to the same control of the row above and below, and when a row leaves its
 * table while the focus is in it, the row that takes its place gets the focus. Only for whoever is at the keyboard: by
 * mouse nothing is moved.
 */
export function useRowFocus() {
  const page = useRef<HTMLElement>(null);
  const place = useRef<Place>(null);
  const isByKeyboard = useRef(false);

  useEffect(() => {
    const onPress = ({ type }: Event) => {
      isByKeyboard.current = type === 'keydown';
    };
    window.addEventListener('keydown', onPress, true);
    window.addEventListener('pointerdown', onPress, true);
    return () => {
      window.removeEventListener('keydown', onPress, true);
      window.removeEventListener('pointerdown', onPress, true);
    };
  }, []);

  // After each change of the tables, as only then it is known what has left.
  useLayoutEffect(() => {
    const was = place.current;
    if (!was) return;
    if (was.row.isConnected) {
      const index = was.row.sectionRowIndex;
      const hasMoved = index !== was.index;
      was.index = index;
      if (hasMoved && isByKeyboard.current && was.row.contains(document.activeElement)) {
        was.row.scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    place.current = null;
    if (!isByKeyboard.current || document.activeElement !== document.body) return;
    const { rows } = was.body;
    const next = was.body.isConnected && (rows[was.index] ?? rows[rows.length - 1]);
    if (next) focusIn(next, was);
    else page.current?.querySelector<HTMLElement>('button, a')?.focus();
  });

  const onFocus = ({ target }: FocusEvent) => {
    place.current = placeOf(target);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const { key, repeat, target } = event;
    const isMenu = target instanceof HTMLSelectElement;
    if (repeat && (key === 'Enter' || (isMenu && key !== 'Tab'))) {
      // By now the focus may be in another row. A key that is held down is not for that one too.
      event.preventDefault();
      return;
    }
    if ((key !== 'ArrowUp' && key !== 'ArrowDown') || hasModifier(event)) return;
    if (isMenu || target instanceof HTMLInputElement) return; // they have a use for these
    const at = placeOf(target as Element);
    const to = at?.body.rows[at.index + (key === 'ArrowUp' ? -1 : 1)];
    if (!at || !to) return;
    event.preventDefault(); // it would scroll the page
    focusIn(to, at);
  };

  return { ref: page, onFocus, onKeyDown };
}

/** Null when it is not in a row of a table. */
function placeOf(control: Element): Place | null {
  const row = control.closest<HTMLTableRowElement>('tbody tr');
  const body = row?.closest('tbody');
  const cell = control.closest<HTMLTableCellElement>('td, th');
  if (!body || !row || !cell) return null;
  const last = row.cells.length - 1;
  const { cellIndex } = cell;
  const at = { body, row, index: row.sectionRowIndex };
  // While its name is typed, the field, Save and Cancel stand for Rename, which the other rows have.
  if (control.matches('input') || (cellIndex === last && row.querySelector('input'))) {
    return { ...at, cell: last, nth: 0 };
  }
  return { ...at, cell: cellIndex, nth: controlsOf(cell).indexOf(control as HTMLElement) };
}

function focusIn(row: HTMLTableRowElement, { cell, nth }: Place) {
  const controls = controlsOf(row.cells[cell]);
  const control = controls[nth];
  // While *not for me* is armed there, Rename is out of sight.
  (control?.checkVisibility() ? control : controls.at(-1))?.focus();
  row.scrollIntoView({ block: 'nearest' }); // all of it, and not only the control
}

const controlsOf = (cell: Element | undefined) => [
  ...(cell?.querySelectorAll<HTMLElement>('button, select') ?? []),
];
