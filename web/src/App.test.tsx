import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { App } from './App';
import { fakeServer } from './make/fakeServer';

const PLACES = ['Listen', 'Library', 'Make'];

// A server that has not answered yet: the places are there without it.
beforeEach(() => vi.stubGlobal('fetch', () => new Promise(() => undefined)));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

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

test.each(PLACES)('the session pill is in the top bar of %s and leads to Make', async (place) => {
  fakeServer();
  open(`/${place.toLowerCase()}`);

  const bar = within(screen.getByRole('banner'));
  await userEvent.click(await bar.findByRole('link', { name: 'GPU idle nothing rented' }));

  expect(shown().page).toBe('Make');
});

test('the sample page has its own address and no place in the top bar', () => {
  open('/sample');
  expect(screen.getByRole('main').getAttribute('aria-label')).toBe('The shared parts');

  cleanup();
  open('/listen');
  const leadsTo = screen.getAllByRole('link').map((link) => link.getAttribute('href'));
  expect(leadsTo).not.toContain('/sample');
});
