import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';

import { App } from '../App';
import { fakeServer, session, track } from './fakeServer';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(address = '/make') {
  render(
    <MemoryRouter initialEntries={[address]}>
      <App />
    </MemoryRouter>,
  );
}

const review = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Review and rent' });
const summary = () => screen.getByRole('complementary', { name: 'This batch' });

test('what is ticked, and how many tracks of it, is in the summary with its price', async () => {
  fakeServer();
  open();
  await userEvent.click(await screen.findByRole('checkbox', { name: 'Glass grid' }));
  await userEvent.click(screen.getByRole('checkbox', { name: 'Lantern hours' }));
  const glass = screen.getByRole('article', { name: 'Glass grid' });
  for (let more = 0; more < 4; more++) {
    await userEvent.click(within(glass).getByRole('button', { name: 'One more' }));
  }

  expect(summary().textContent).toContain('$0.04about, for 6 tracks in about 11 min');
  expect(summary().textContent).toContain('Glass grid5 tracksLantern hours1 track');
  expect(summary().textContent).toContain('RTX A4500');
  expect(review().disabled).toBe(false);
});

test('with nothing ticked there is nothing to review, and the summary says so', async () => {
  fakeServer();
  open();
  const box = await screen.findByRole('checkbox', { name: 'Glass grid' });
  expect(review().disabled).toBe(true);
  expect(summary().textContent).toContain('Tick a preset');

  await userEvent.click(box);
  await userEvent.click(box);

  expect(review().disabled).toBe(true);
});

test('when no GPU can be rented the summary says why, and there is nothing to review', async () => {
  fakeServer({ offers: [], why_none: 'There is no key.' });
  open();
  await userEvent.click(await screen.findByRole('checkbox', { name: 'Glass grid' }));

  expect(await within(summary()).findByText('There is no key.')).toBeDefined();
  expect(review().disabled).toBe(true);
});

const RUNNING = session({
  state: 'running',
  gpu: 'Pretend GPU',
  price: 0.25,
  clock: 374,
  cost: 0.0231,
  steps: [
    { name: 'waiting', track: null, started: 0, ended: 41 },
    { name: 'starting', track: null, started: 41, ended: 133 },
    { name: 'loading', track: null, started: 133, ended: 300 },
    { name: 'making', track: 1, started: 300, ended: 360 },
    { name: 'copying', track: 1, started: 360, ended: 365 },
    { name: 'making', track: 2, started: 365, ended: null },
  ],
  tracks: [track(1, { state: 'made', name: 'Harbor Lamp' }), track(2, { state: 'making' })],
});

test('a session that runs is shown in place of the presets', async () => {
  fakeServer({ session: RUNNING });
  open();

  const steps = await screen.findByRole('list', { name: 'Session' });
  expect(within(steps).getByText('making track 2 of 2')).toBeDefined();
  expect(steps.querySelector('[aria-current="step"]')?.textContent).toContain('making track 2');
  const tracks = screen.getByRole('list', { name: 'Tracks' });
  expect([...tracks.children].map((row) => row.textContent)).toEqual([
    '1Harbor LampGlass grid · Electronic · Steadynew',
    '2Glass grid · 2 of 2Electronic · Steadymaking',
  ]);
  expect(screen.queryByRole('checkbox')).toBeNull();
});

test('the pill has the clock and the cost of the session on every page, and says PRACTICE', async () => {
  fakeServer({ practice: true, session: RUNNING });
  open('/library');

  const name = 'PRACTICE GPU running 6:14 · $0.03 of $0.25';
  expect(await screen.findByRole('link', { name })).toBeDefined();
});

test('once all is over the summary says what was made, for how much', async () => {
  fakeServer({
    session: session({
      ...RUNNING,
      state: 'released',
      ending: 'done',
      over: true,
      released_at: new Date(2026, 11, 25, 14, 21).toISOString(),
      tracks: [track(1, { state: 'made', name: 'Harbor Lamp' }), track(2, { state: 'made' })],
    }),
  });
  open();

  const status = '2 tracks made in 6:14 for $0.03. GPU released at 14:21.';
  expect(await screen.findByText(status)).toBeDefined();
  expect(screen.getByRole('button', { name: 'Make more' })).toBeDefined();
  expect(screen.getByRole('link', { name: 'GPU released $0.03 spent' })).toBeDefined();
});
