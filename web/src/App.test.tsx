import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test } from 'vitest';

import { App } from './App';

const PLACES = ['Listen', 'Library', 'Make'];

afterEach(cleanup);

function open(address: string) {
  render(
    <MemoryRouter initialEntries={[address]}>
      <App />
    </MemoryRouter>,
  );
}

/** The place whose page is shown, and the places the top bar marks as current. */
function shown() {
  const marked = screen.getAllByRole('link', { current: 'page' });
  return {
    page: screen.getByRole('main').getAttribute('aria-label'),
    marked: marked.map((link) => link.textContent),
  };
}

test('the top bar holds the name and the three places, in their order', () => {
  open('/listen');

  expect(screen.getByRole('banner').textContent).toMatch(/^syntone/);
  const places = screen.getByRole('navigation', { name: 'Places' });
  expect([...places.children].map((link) => link.textContent)).toEqual(PLACES);
});

test.each(PLACES)('%s has its own address and is the one marked', (place) => {
  open(`/${place.toLowerCase()}`);

  expect(shown()).toEqual({ page: place, marked: [place] });
});

test.each(PLACES)('%s is reached by a click', async (place) => {
  open(place === 'Make' ? '/listen' : '/make');

  await userEvent.click(screen.getByRole('link', { name: place }));

  expect(shown()).toEqual({ page: place, marked: [place] });
});

test.each(['/', '/nowhere', '/listen/nowhere'])('%s leads to Listen', (address) => {
  open(address);

  expect(shown()).toEqual({ page: 'Listen', marked: ['Listen'] });
});
