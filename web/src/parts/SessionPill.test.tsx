import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test } from 'vitest';

import { SessionPill } from '.';

afterEach(cleanup);

const pill = (element: React.ReactElement) => <MemoryRouter>{element}</MemoryRouter>;

test.each([
  [<SessionPill key="" state="idle" />, 'GPU idle nothing rented'],
  [<SessionPill key="" state="waiting" />, 'Waiting for a GPU nothing rented'],
  [
    <SessionPill key="" state="running" detail="6:14 · $0.02 of $0.25" />,
    'GPU running 6:14 · $0.02 of $0.25',
  ],
  [<SessionPill key="" state="released" detail="$0.04 spent" />, 'GPU released $0.04 spent'],
  [<SessionPill key="" state="unconfirmed" />, 'Release not confirmed'],
  [<SessionPill key="" state="unknown" detail="no answer yet" />, 'GPU unknown no answer yet'],
  [<SessionPill key="" state="idle" practice />, 'PRACTICE GPU idle nothing rented'],
])('the session pill leads to Make and reads %s', (element, name) => {
  render(pill(element));

  expect(screen.getByRole('link', { name }).getAttribute('href')).toBe('/make');
});

test('a new state is announced, the running clock is not, and a failure is an alert', () => {
  const { rerender } = render(pill(<SessionPill state="running" detail="6:14" />));
  const status = screen.getByRole('status');
  expect(status.textContent).toContain('GPU running');
  expect(screen.getByText('6:14').getAttribute('aria-live')).toBe('off');

  rerender(pill(<SessionPill state="released" detail="$0.04 spent" />));
  expect(screen.getByRole('status')).toBe(status);

  rerender(pill(<SessionPill state="unconfirmed" />));
  expect(screen.getByRole('alert').textContent).toContain('Release not confirmed');
  expect(screen.getByRole('status')).toBe(status); // for what comes after it
  expect(status.textContent).toBe('');

  rerender(pill(<SessionPill state="released" detail="$0.04 spent" />));
  expect(status.textContent).toContain('GPU released');
  expect(screen.queryByRole('alert')).toBeNull();
});

test('the pill keeps the focus when a release is not confirmed, and when it is after all', () => {
  const { rerender } = render(pill(<SessionPill state="unknown" detail="no answer yet" />));
  const link = () => screen.getByRole('link');
  link().focus();

  rerender(pill(<SessionPill state="unconfirmed" />));
  expect(document.activeElement).toBe(link());
  rerender(pill(<SessionPill state="unknown" detail="the session cannot be read" />));
  expect(document.activeElement).toBe(link());

  link().blur();
  rerender(pill(<SessionPill state="unconfirmed" />));
  expect(document.activeElement).toBe(document.body);
});
