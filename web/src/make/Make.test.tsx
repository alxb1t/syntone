import { cleanup, render, screen, waitForElementToBeRemoved, within } from '@testing-library/react';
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

const stateOf = (name: string) => screen.findByRole('link', { name });

test('while there is no stock it says since when it tries, and can be given up', async () => {
  const { asked } = fakeServer({
    session: session({
      tries: 7,
      clock: 192,
      started_at: new Date(2026, 11, 25, 14, 2).toISOString(),
    }),
  });
  open();

  expect(await screen.findByRole('heading', { name: 'No GPU in stock' })).toBeDefined();
  const words =
    'Trying again every 30 seconds since 14:02. 7 tries so far. ' +
    'Nothing is rented and nothing is charged while waiting.';
  expect(screen.getByText(words)).toBeDefined();
  expect(await stateOf('Waiting for a GPU nothing rented')).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Stop now' })).toBeNull();

  await userEvent.click(screen.getByRole('button', { name: 'Give up' }));

  expect(asked).toEqual(['POST /api/session/1/stop']);
});

test('a session that runs is stopped with one press, until it has its ending', async () => {
  const { said, asked } = fakeServer({ session: RUNNING });
  open();
  const stop = await screen.findByRole<HTMLButtonElement>('button', { name: 'Stop now' });
  expect(screen.getByText('Releases the GPU. Keeps what is already made.')).toBeDefined();

  said.session = { ...RUNNING, ending: 'stopped' };
  await userEvent.click(stop);

  expect(asked).toEqual(['POST /api/session/1/stop']);
  expect(screen.queryByRole('button', { name: 'Stop now' })).toBeNull();
});

test('when the server does not take the stop, that is said and it can be pressed again', async () => {
  const { said } = fakeServer({ session: RUNNING });
  open();
  const stop = await screen.findByRole<HTMLButtonElement>('button', { name: 'Stop now' });

  said.gone = true;
  await userEvent.click(stop);

  expect(await screen.findByText('Syntone did not answer. Press it again.')).toBeDefined();
  expect(stop.disabled).toBe(false);
});

const ENDED = session({
  ...RUNNING,
  state: 'released',
  over: true,
  released_at: new Date(2026, 11, 25, 14, 21).toISOString(),
  tracks: [track(1, { state: 'made', name: 'Harbor Lamp' }), track(2, { state: 'not made' })],
});
const SOME = '1 of 2 tracks made in 6:14 for $0.03. GPU released at 14:21.';

test.each([
  [{ ending: 'stopped' as const }, 'Stopped', SOME],
  [{ ending: 'limit' as const }, 'The spend limit was reached', SOME],
  [{ ending: 'quit' as const }, 'Syntone was quit', SOME],
  [
    {
      ending: 'failed' as const,
      tracks: [track(1, { state: 'made' }), track(2, { state: 'failed' })],
    },
    'Failed on track 2 of 2',
    SOME,
  ],
  [
    { ending: 'failed' as const, price: null, gpu: null, released_at: null, tracks: [track(1)] },
    'Failed',
    '0 of 1 track made. Nothing was rented and nothing was charged.',
  ],
  [
    { ending: 'given up' as const, price: null, gpu: null, tracks: [track(1), track(2)] },
    'Given up',
    '0 of 2 tracks made. Nothing was rented and nothing was charged.',
  ],
])('the summary says how it ended: %o', async (changes, title, words) => {
  fakeServer({ session: { ...ENDED, ...changes } });
  open();

  const summary = within(await screen.findByRole('region', { name: title }));
  expect(summary.getByText(words)).toBeDefined();
  expect(summary.getByRole('button', { name: 'Make more' })).toBeDefined();
});

test('what failed is said', async () => {
  fakeServer({ session: { ...ENDED, ending: 'failed', why: 'The model ran out of memory.' } });
  open();

  expect(await screen.findByText('The model ran out of memory.')).toBeDefined();
});

test('a release that is not confirmed is said on every page, and asked for again on Make', async () => {
  const { said, asked } = fakeServer({
    release: { unconfirmed: true, asking: false },
    session: { ...RUNNING, state: 'unconfirmed', ending: 'done' },
  });
  open('/library');
  await userEvent.click(await stateOf('Release not confirmed'));

  const notice = within(screen.getByRole('region', { name: 'Release not confirmed' }));
  expect(notice.getByText(/It may still be rented and cost money\./)).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Stop now' })).toBeNull();
  said.release = { unconfirmed: true, asking: true };
  await userEvent.click(notice.getByRole('button', { name: 'Release again' }));

  expect(asked).toEqual(['POST /api/release']);
  expect(notice.getByRole<HTMLButtonElement>('button').disabled).toBe(true);
  expect(notice.getByText('Asking the provider.')).toBeDefined();
});

test('nothing is rented while the release of an earlier GPU is not confirmed', async () => {
  fakeServer({ release: { unconfirmed: true, asking: false } });
  open();
  await userEvent.click(await screen.findByRole('checkbox', { name: 'Glass grid' }));

  expect(screen.getByRole('button', { name: 'Release again' })).toBeDefined();
  expect(review().disabled).toBe(true);
  expect(summary().textContent).toContain('The GPU before is not confirmed as released.');
  expect(await stateOf('Release not confirmed')).toBeDefined();
});

test('when Syntone is quit the page says that it shows what was last known', async () => {
  const { said } = fakeServer({ session: RUNNING });
  open();
  await screen.findByRole('list', { name: 'Session' });

  said.gone = true;

  const words = 'Syntone does not answer. This is what it said last.';
  expect(await screen.findByText(words, {}, { timeout: 4000 })).toBeDefined();
  said.gone = false;
  await waitForElementToBeRemoved(() => screen.queryByText(words), { timeout: 4000 });
});

test('in practice mode a scenario is chosen, and it says what will happen', async () => {
  const { asked } = fakeServer({ practice: true });
  open();

  const practice = within(await screen.findByRole('group', { name: 'Practice' }));
  expect(
    (await practice.findByRole<HTMLInputElement>('radio', { name: 'A normal run' })).checked,
  ).toBe(true);
  await userEvent.click(practice.getByRole('radio', { name: 'A track fails' }));

  expect(asked).toEqual(['PUT /api/practice']);
  expect(await practice.findByText('The second track breaks the GPU.')).toBeDefined();
});

test('outside practice there is no scenario to choose', async () => {
  fakeServer();
  open();
  await screen.findByRole('checkbox', { name: 'Glass grid' });

  expect(screen.queryByRole('group', { name: 'Practice' })).toBeNull();
});
