import {
  act,
  cleanup,
  render,
  screen,
  waitForElementToBeRemoved,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';

import { App } from '../App';
import type { Session } from '../session/api';
import { fakeServer, session, track } from './fakeServer';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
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
  maybe_rented: true,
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
  expect(screen.getByText('1 of 2 landed')).toBeDefined();
  expect(screen.queryByRole('checkbox')).toBeNull();
});

test('bars show the share of the limit, and how far the track that is made will be', async () => {
  fakeServer({ session: { ...RUNNING, cost: 0.02, clock: 380 } });
  open();

  const spent = await screen.findByRole('img', { name: '$0.02 of the $0.25 limit' });
  expect(spent.querySelector('div')?.style.width).toBe('8%');
  const making = screen.getByRole('img', { name: 'Making, about 25% done' });
  expect(making.querySelector('div')?.style.width).toBe('25%');
  expect(making.closest('li')?.textContent).toContain('2 of 2');
});

test('each track says where it is', async () => {
  const states = [
    'made',
    'measuring',
    'copying',
    'making',
    'queued',
    'failed',
    'not made',
  ] as const;
  fakeServer({
    session: {
      ...RUNNING,
      tracks: states.map((state, index) =>
        track(index + 1, { state, name: state === 'made' ? 'Harbor Lamp' : null }),
      ),
    },
  });
  open();

  const rows = within(await screen.findByRole('list', { name: 'Tracks' })).getAllByRole('listitem');
  expect(rows.map((row) => row.lastElementChild?.textContent)).toEqual(['new', ...states.slice(1)]);
});

test('a track that was deleted since says so in its session, and is not one to make again', async () => {
  const deleted = track(2, { state: 'made', track: 'two' });
  const tracks = [ENDED.tracks[0] ?? deleted, deleted, track(3, { state: 'not made' })];
  fakeServer({ session: { ...ENDED, ending: 'stopped', tracks } });
  open();

  const rows = within(await screen.findByRole('list', { name: 'Tracks' })).getAllByRole('listitem');
  expect(rows.map((row) => row.lastElementChild?.textContent)).toEqual([
    'new',
    'deleted',
    'not made',
  ]);
  expect(rows[1]?.textContent).toContain('Glass grid · 2 of 3');
  await userEvent.click(screen.getByRole('button', { name: 'Make the missing 1' }));
  expect(await glassCount()).toBe('1');
});

test('the pill has the clock and the cost of the session on every page, and says PRACTICE', async () => {
  fakeServer({ practice: true, session: RUNNING });
  open('/library');

  const name = 'PRACTICE GPU running 6:14 · $0.03 of $0.25';
  expect(await screen.findByRole('link', { name })).toBeDefined();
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
  expect(screen.getByText('waiting')).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Stop now' })).toBeNull();

  await userEvent.click(screen.getByRole('button', { name: 'Give up' }));

  expect(asked).toEqual(['POST /api/session/1/stop']);
});

test('when it is not for lack of stock, it says why the last try failed', async () => {
  const waits = session({ tries: 7, why_none: 'The provider refuses the key.' });
  const { said } = fakeServer({ session: waits });
  open();

  const notice = await screen.findByRole('region', { name: 'The last try failed' });
  expect(within(notice).getByRole('status').textContent).toContain('The provider refuses the key.');
  expect(notice.textContent).toContain('Trying again every 30 seconds');
  expect(within(notice).getByRole('button', { name: 'Give up' })).toBeDefined();
  expect(screen.queryByText('No GPU in stock')).toBeNull();

  said.session = { ...waits, why_none: null };
  expect(
    await screen.findByRole('region', { name: 'No GPU in stock' }, { timeout: 4000 }),
  ).toBeDefined();
});

/** Ticks Glass grid and rents for it: this is the session then. */
async function rent(session: Session) {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true; // jsdom has none
  };
  const { said } = fakeServer();
  open();
  await userEvent.click(await screen.findByRole('checkbox', { name: 'Glass grid' }));
  await userEvent.click(review());
  said.session = session;
  await userEvent.click(screen.getByRole('button', { name: /^Rent now/ }));
  expect(document.activeElement).toBe(await screen.findByRole('heading', { name: 'Session' }));
  return said;
}

test('given up, it is back at choosing, with the batch as it was', async () => {
  const said = await rent(session({ tries: 1 }));

  said.session = null;
  await userEvent.click(screen.getByRole('button', { name: 'Give up' }));

  const box = await screen.findByRole<HTMLInputElement>('checkbox', { name: 'Glass grid' });
  expect(box.checked).toBe(true);
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Presets' }));
});

test('given up after a reload, the batch is chosen as it was asked for', async () => {
  const { said, asked } = fakeServer({
    session: session({
      tries: 1,
      limit: 0.1,
      highest_price: 0.26,
      tracks: [
        track(1, { prompt: 'brighter' }),
        track(2, { prompt: 'brighter' }),
        track(3, { preset: null, prompt: 'rain on a roof' }),
      ],
    }),
  });
  open();
  const giveUp = await screen.findByRole('button', { name: 'Give up' });

  said.session = null;
  await userEvent.click(giveUp);

  expect(asked).toEqual(['POST /api/session/1/stop']);
  expect(await glassCount()).toBe('2');
  expect(screen.getByDisplayValue('brighter')).toBeDefined();
  expect(screen.getByRole('article', { name: 'New prompt 1' }).textContent).toContain('rain on a');
  expect(screen.getByLabelText<HTMLInputElement>('Spend limit').value).toBe('0.10');
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true; // jsdom has none
  };
  await userEvent.click(review());
  expect(screen.getByLabelText<HTMLInputElement>('Highest price').value).toBe('0.26');
});

test('it is given up also when the presets cannot be read', async () => {
  const { said, asked } = fakeServer({ session: session({ tries: 1 }), broken: '/api/presets' });
  open();
  const giveUp = await screen.findByRole('button', { name: 'Give up' });

  said.session = null;
  await userEvent.click(giveUp);

  expect(asked).toEqual(['POST /api/session/1/stop']);
  expect(await stateOf('GPU idle nothing rented')).toBeDefined();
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
  expect(screen.getByText('Releasing the GPU.')).toBeDefined();
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Session' }));
});

test('a session that was begun elsewhere can be stopped, right after one that was stopped here', async () => {
  const { said, asked } = fakeServer({ session: RUNNING });
  open();
  await userEvent.click(await screen.findByRole('button', { name: 'Stop now' }));

  said.session = { ...RUNNING, id: 2, limit: 0.4 };
  await screen.findByText('of $0.40', undefined, { timeout: 4000 });
  await userEvent.click(screen.getByRole('button', { name: 'Stop now' }));

  expect(asked).toEqual(['POST /api/session/1/stop', 'POST /api/session/2/stop']);
});

test('when the server does not take the stop, that is said and it can be pressed again', async () => {
  const { said } = fakeServer({ session: RUNNING });
  open();
  const stop = await screen.findByRole<HTMLButtonElement>('button', { name: 'Stop now' });

  said.gone = true;
  await userEvent.click(stop);

  expect(await screen.findByText('Syntone did not answer. Press it again.')).toBeDefined();
  expect(document.activeElement).toBe(stop);
  said.gone = false;
  await userEvent.keyboard('{Enter}');
  expect(screen.queryByText('Syntone did not answer. Press it again.')).toBeNull();
});

const ENDED = session({
  ...RUNNING,
  state: 'released',
  over: true,
  released_at: new Date(2026, 11, 25, 14, 21).toISOString(),
  tracks: [track(1, { state: 'made', name: 'Harbor Lamp' }), track(2, { state: 'not made' })],
});
const MADE = [track(1, { state: 'made', name: 'Harbor Lamp' }), track(2, { state: 'made' })];
const RELEASED = 'Released at 14:21. Final cost $0.03.';
const NOTHING_RENTED = 'None was rented. Nothing was charged.';
const kept = (count: string) => `${count}, copied to the library and waiting for an audition.`;

/** What the summary says, line by line. */
const lines = (summary: HTMLElement) =>
  [...summary.querySelectorAll('h2, dt, dd, button')].map((line) => line.textContent);

test.each<[Partial<Session>, 'alert' | 'status', string[]]>([
  [
    { ending: 'done', tracks: MADE },
    'status',
    ['Done', 'Kept', kept('2 tracks'), 'GPU', RELEASED, 'Open Listen', 'Make more'],
  ],
  [
    { ending: 'done', why: 'Track 2 was not copied.' },
    'alert',
    [
      'Done, but for 1 track',
      'What failed',
      'Track 2 was not copied.',
      'Kept',
      kept('1 track'),
    ].concat(['GPU', RELEASED, 'Open Listen', 'Make the missing 1']),
  ],
  [
    { ending: 'stopped' },
    'status',
    ['Stopped', 'Kept', kept('1 track'), 'GPU', RELEASED, 'Open Listen', 'Make the missing 1'],
  ],
  [
    { ending: 'limit', tracks: [track(1, { state: 'not made' })] },
    'status',
    ['The spend limit was reached', 'Kept', 'No track was finished.', 'GPU', RELEASED].concat(
      'Make the missing 1',
    ),
  ],
  [
    { ending: 'quit' },
    'status',
    ['Syntone was quit', 'Kept', kept('1 track'), 'GPU', RELEASED].concat([
      'Open Listen',
      'Make the missing 1',
    ]),
  ],
  [
    {
      ending: 'failed',
      why: 'The model ran out of memory.',
      tracks: [track(1, { state: 'made' }), track(2, { state: 'failed' })],
    },
    'alert',
    ['Failed on track 2 of 2', 'What failed', 'The model ran out of memory.', 'Kept'].concat([
      kept('1 track'),
      'GPU',
      RELEASED,
      'Open Listen',
      'Make the missing 1',
    ]),
  ],
  [
    {
      ending: 'failed',
      why: 'The key is wrong.',
      price: null,
      gpu: null,
      maybe_rented: false,
      steps: [{ name: 'waiting', track: null, started: 0, ended: 1 }],
      tracks: [track(1, { state: 'not made' })],
    },
    'alert',
    ['Failed while waiting for a GPU', 'What failed', 'The key is wrong.', 'Kept'].concat([
      'No track was finished.',
      'GPU',
      NOTHING_RENTED,
      'Make the missing 1',
    ]),
  ],
  [
    {
      ending: 'failed',
      why: 'The answer was lost.',
      price: null,
      gpu: null,
      maybe_rented: true,
      steps: [{ name: 'waiting', track: null, started: 0, ended: 1 }],
      tracks: [track(1, { state: 'not made' })],
    },
    'alert',
    ['Failed while waiting for a GPU', 'What failed', 'The answer was lost.', 'Kept'].concat([
      'No track was finished.',
      'GPU',
      'Released at 14:21. It is not known whether one was rented before, and charged.',
      'Make the missing 1',
    ]),
  ],
])('the summary says how it ended, and what is left to do: %o', async (changes, role, words) => {
  fakeServer({ session: { ...ENDED, ...changes } });
  open();

  const summary = await screen.findByRole('region', { name: words[0] });
  expect(lines(summary)).toEqual(words);
  expect(within(summary).getByRole(role).textContent).toContain(words[0]);
});

test('a cost that is not known is nowhere said to be none', async () => {
  const unknown = { price: null, gpu: null, cost: 0, maybe_rented: true };
  const { said } = fakeServer({ session: { ...ENDED, ending: 'quit', ...unknown } });
  open();

  expect(await stateOf('GPU released cost not known')).toBeDefined();
  expect(screen.getAllByText('cost not known')).toHaveLength(2); // in the pill and under the figure
  expect(screen.queryByText(/nothing|Nothing/)).toBeNull();

  said.session = session({ maybe_rented: true, tries: 2 }); // it is being asked for one
  expect(await screen.findByText('nothing charged', {}, { timeout: 4000 })).toBeDefined();
});

test('while a GPU that may have been rented is released, nothing says that there is none', async () => {
  fakeServer({ session: session({ tries: 2, ending: 'quit', maybe_rented: true }) });
  open();

  expect(await stateOf('GPU unknown asking the provider')).toBeDefined();
  expect(screen.getByText('cost not known')).toBeDefined();
  expect(screen.getByText('Ending the session.')).toBeDefined();
  expect(screen.queryByText(/nothing|Nothing|Trying|stock/)).toBeNull();
});

test('once it is given up it does not wait any more, and nothing was rented', async () => {
  fakeServer({ session: session({ tries: 2, ending: 'given up' }) });
  open();

  expect(await stateOf('GPU idle nothing rented')).toBeDefined();
  expect(screen.getByText('nothing charged')).toBeDefined();
  expect(screen.queryByText(/Trying|stock/)).toBeNull();
});

test('Open Listen leaves the summary: the pill is idle, and the focus on the place', async () => {
  const { asked } = fakeServer({ session: { ...ENDED, ending: 'stopped' } });
  open();
  expect(await stateOf('GPU released $0.03 spent')).toBeDefined();
  await userEvent.click(await screen.findByRole('button', { name: 'Open Listen' }));

  expect(asked).toEqual(['POST /api/session/1/seen']);
  expect(await stateOf('GPU idle nothing rented')).toBeDefined();
  expect(screen.getByRole('main', { name: 'Listen' })).toBeDefined();
  expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Listen' }));
});

const glassCount = async () =>
  within(await screen.findByRole('group', { name: 'Tracks of Glass grid' })).getByRole('status')
    .textContent;

test('Make the missing goes back to choosing with just these, as they were asked for', async () => {
  const missing = { state: 'not made' as const, prompt: 'brighter' };
  fakeServer({
    session: {
      ...ENDED,
      ending: 'failed',
      tracks: [
        track(1, { state: 'made' }),
        track(2, { ...missing, state: 'failed' }),
        track(3, missing),
        track(4, { ...missing, preset: null, prompt: 'rain on a roof', length: 120 }),
      ],
    },
  });
  open();
  await userEvent.click(await screen.findByRole('button', { name: 'Make the missing 3' }));

  expect(await glassCount()).toBe('2');
  const prompt = screen.getByLabelText<HTMLTextAreaElement>('Prompt for Glass grid, this run only');
  expect(prompt.value).toBe('brighter');
  const own = screen.getByRole('article', { name: 'New prompt 1' });
  expect(own.textContent).toContain('rain on a roof');
  expect(own.textContent).toContain('2 min');
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Presets' }));
});

test('after a session that made all of it nothing is chosen any more', async () => {
  await rent({ ...ENDED, ending: 'done', tracks: MADE });
  await userEvent.click(screen.getByRole('button', { name: 'Make more' }));

  const box = await screen.findByRole<HTMLInputElement>('checkbox', { name: 'Glass grid' });
  expect(box.checked).toBe(false);
});

test('after another end what was chosen still is', async () => {
  await rent({ ...ENDED, ending: 'stopped' });
  await userEvent.click(screen.getByRole('button', { name: 'Open Listen' }));
  await userEvent.click(await screen.findByRole('link', { name: 'Make' }));

  const box = await screen.findByRole<HTMLInputElement>('checkbox', { name: 'Glass grid' });
  expect(box.checked).toBe(true);
});

test('when the summary cannot be left, it says why and stays', async () => {
  const { said } = fakeServer({ session: { ...ENDED, ending: 'stopped' }, refusal: 'Not now.' });
  open();
  const more = await screen.findByRole('button', { name: 'Make the missing 1' });
  await userEvent.click(more);

  expect(await screen.findByText('The summary was not left. Not now.')).toBeDefined();
  expect(document.activeElement).toBe(more);
  said.refusal = null;
  await userEvent.click(more);
  expect(await screen.findByRole('checkbox', { name: 'Glass grid' })).toBeDefined();
});

test('a release that is not confirmed is said on every page, and asked for again on Make', async () => {
  const { said, asked } = fakeServer({
    release: { unconfirmed: true, asking: false },
    session: { ...RUNNING, state: 'unconfirmed', ending: 'done' },
  });
  open('/library');
  await userEvent.click(await stateOf('Release not confirmed'));

  const notice = within(screen.getByRole('region', { name: 'Release not confirmed' }));
  expect(notice.getByRole('alert').textContent).toContain('Release not confirmed');
  expect(notice.getByText(/It may still be rented and cost money\./)).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Stop now' })).toBeNull();
  said.release = { unconfirmed: true, asking: true };
  await userEvent.click(notice.getByRole('button', { name: 'Release again' }));

  expect(asked).toEqual(['POST /api/release']);
  await userEvent.keyboard('{Enter}');
  expect(asked).toHaveLength(1); // it waits, and keeps the focus
  expect(document.activeElement).toBe(notice.getByRole('button', { name: 'Release again' }));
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
  expect(await stateOf('GPU unknown Syntone does not answer')).toBeDefined();
  said.gone = false;
  await waitForElementToBeRemoved(() => screen.queryByText(words), { timeout: 4000 });
  expect(await stateOf('GPU running 6:14 · $0.03 of $0.25')).toBeDefined();
});

test('before the first answer the pill does not say what the GPU does', async () => {
  fakeServer();
  open('/listen');

  expect(screen.getByRole('link', { name: 'GPU unknown no answer yet' })).toBeDefined();
  expect(await stateOf('GPU idle nothing rented')).toBeDefined();
});

test('a release that was not confirmed stays in sight when Syntone does not answer', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { said } = fakeServer({ release: { unconfirmed: true, asking: false } });
  open();
  await stateOf('Release not confirmed');

  said.gone = true;
  await pass(2000);

  expect(screen.getByText(/^Syntone does not answer/)).toBeDefined();
  expect(await stateOf('Release not confirmed')).toBeDefined();
});

const pass = (milliseconds: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds);
  });

test('the session is read every 2 seconds, on every page', async () => {
  vi.useFakeTimers();
  fakeServer();
  const fetched = vi.spyOn(globalThis, 'fetch');
  const reads = () => fetched.mock.calls.filter(([address]) => address === '/api/session');
  open('/listen');
  await pass(0);
  expect(reads()).toEqual([['/api/session', { method: undefined }]]);

  await pass(1999);
  expect(reads()).toHaveLength(1);
  await pass(1);
  expect(reads()).toHaveLength(2);
  await pass(10_000);
  expect(reads()).toHaveLength(7);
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
