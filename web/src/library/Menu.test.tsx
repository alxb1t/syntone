import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

import { Menu } from './Menu';

afterEach(cleanup);

/** The select, as it is once the menu has the focus. */
function reached() {
  render(<Menu label="Mood" choices={['Calm', 'Steady']} chosen="Calm" onChange={vi.fn()} />);
  fireEvent.focus(screen.getByRole('combobox'));
  return screen.getByRole<HTMLSelectElement>('combobox');
}

test.each(['ArrowUp', 'ArrowDown'])('%s opens the list, and does nothing else', (key) => {
  const select = reached();
  const showPicker = vi.fn();
  Object.assign(select, { showPicker });
  expect(fireEvent.keyDown(select, { key })).toBe(false);
  expect(showPicker).toHaveBeenCalledOnce();
});

// Safari, which opens the list by these keys itself.
test.each(['ArrowUp', 'ArrowDown'])('%s is the browser’s where no page can open a list', (key) => {
  const select = reached();
  expect('showPicker' in select).toBe(false); // nor has jsdom it
  expect(fireEvent.keyDown(select, { key })).toBe(true);
});
