import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  waitForElementToBeRemoved,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';

import { App } from '../App';
import { track as auditioned } from '../audition/fakeTracks';
import type { Session } from '../session/api';
import { fakeServer, PRESETS, session, track } from './fakeServer';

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
  tracks: [
    track(1, { state: 'made', name: 'Harbor Lamp', is_new: true }),
    track(2, { state: 'making' }),
  ],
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

test.each<[string, Partial<Session>, string[]]>([
  [
    'runs',
    {},
    [
      'waiting for a GPU, done, 0:41',
      'starting, done, 1:32',
      'loading the models, done, 2:47',
      'making track 2 of 2, now, 1:09',
      'copying, to come, ',
      'done, GPU released, to come, ',
    ],
  ],
  [
    'was stopped while it made a track',
    {
      ending: 'stopped',
      steps: [
        ...RUNNING.steps.map((step) => ({ ...step, ended: step.ended ?? 370 })),
        { name: 'releasing', track: null, started: 370, ended: null },
      ],
    },
    ['making track 2 of 2, cut short, 1:05', 'copying 1 track, done, 0:05'],
  ],
  [
    'failed before it made one',
    {
      ending: 'failed',
      steps: [
        { name: 'waiting', track: null, started: 0, ended: 41 },
        { name: 'starting', track: null, started: 41, ended: 133 },
        { name: 'releasing', track: null, started: 133, ended: null },
      ],
    },
    [
      'starting, failed',
      'loading the models, left out, ',
      'making 2 tracks, left out, ',
      'copying, left out, ',
    ],
  ],
])('each step of a session that %s has its state in words', async (_, changes, expected) => {
  fakeServer({ session: { ...RUNNING, ...changes } });
  open();

  const steps = await screen.findByRole('list', { name: 'Session' });
  const read = [...steps.children].map((step) =>
    [...step.children]
      .filter((part) => part.getAttribute('aria-hidden') !== 'true')
      .map((part) => part.textContent)
      .join(', '),
  );
  expect(read).toEqual(expect.arrayContaining(expected));
});

test('bars show the share of the limit, and how far the track that is made will be', async () => {
  fakeServer({ session: { ...RUNNING, cost: 0.02, clock: 380 } });
  open();

  const spent = await screen.findByRole('img', { name: '$0.02 of the $0.25 limit' });
  expect(spent.querySelector('div')?.style.width).toBe('8%');
  const making = screen.getByRole('img', { name: 'Making, about 18% done' });
  expect(making.querySelector('div')?.style.width).toBe('17.5%');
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
  expect(rows.map((row) => row.lastElementChild?.textContent)).toEqual(states);
});

test('a track that was made is said to be new until it is judged', async () => {
  const made = track(1, { state: 'made', is_new: true });
  const { said } = fakeServer({ session: { ...RUNNING, tracks: [made, track(2)] } });
  open();
  const rows = within(await screen.findByRole('list', { name: 'Tracks' })).getAllByRole('listitem');
  expect(rows[0]?.lastElementChild?.textContent).toBe('new');

  said.session = { ...RUNNING, tracks: [{ ...made, is_new: false }, track(2)] };
  await waitFor(
    () => {
      expect(rows[0]?.lastElementChild?.textContent).toBe('made');
    },
    {
      timeout: 4000,
    },
  );
});

test('a track that was deleted since says so in its session, and is not one to make again', async () => {
  const deleted = track(2, { state: 'made', track: 'two', name: null });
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

const offer = (gpu: string, price: number, in_stock: boolean) => ({
  gpu,
  price,
  in_stock,
  beside: 0,
  kept: 0,
});

const LID =
  'Keep the lid open until the GPU is released. ' +
  'While this computer sleeps, the GPU runs on until the limit is spent.';

test.each<[string, Session]>([
  ['makes tracks', RUNNING],
  ['is stopped, and its GPU not released yet', { ...RUNNING, ending: 'stopped' }],
])('a session that %s says that the lid stays open', async (_, session) => {
  fakeServer({ session });
  open();

  await screen.findByRole('list', { name: 'Tracks' });
  expect(screen.getByText(LID)).toBeDefined();
});

test.each<[string, Session]>([
  ['waits for a GPU', session({ tries: 3 })],
  ['has released its GPU', { ...RUNNING, state: 'released', ending: 'done' }],
])('a session that %s says nothing of the lid', async (_, session) => {
  fakeServer({ session });
  open();

  await screen.findByRole('list', { name: 'Tracks' });
  expect(screen.queryByText(/the lid/)).toBeNull();
});

test('while no GPU is free it says for which it waits and since when, and can be given up', async () => {
  const { asked } = fakeServer({
    offers: [offer('NVIDIA RTX A4500', 0.25, false), offer('NVIDIA RTX A5000', 0.27, false)],
    session: session({
      tries: 7,
      clock: 192,
      started_at: new Date(2026, 11, 25, 14, 2).toISOString(),
    }),
  });
  open();

  expect(await screen.findByRole('heading', { name: 'Waiting for a free GPU' })).toBeDefined();
  expect(
    await screen.findByText(
      'All GPUs up to $0.30 an hour are taken now: RTX A4500, RTX A5000. Syntone takes the first that is free.',
    ),
  ).toBeDefined();
  const words =
    'Trying again every 30 seconds since 14:02. 7 tries so far. ' +
    'Nothing is rented and nothing is charged while waiting.';
  expect(screen.getByText(words)).toBeDefined();
  expect(await stateOf('Waiting for a GPU nothing rented')).toBeDefined();
  expect(screen.getByText('waiting for a free GPU')).toBeDefined();
  expect(screen.queryByRole('button', { name: /^Rent the/ })).toBeNull();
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
  expect(screen.queryByText('Waiting for a free GPU')).toBeNull();

  said.session = { ...waits, why_none: null };
  expect(
    await screen.findByRole('region', { name: 'Waiting for a free GPU' }, { timeout: 4000 }),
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

/** As RunPod's are: the disk is billed beside the price, and a part of each limit is kept for a slow start. */
const real = (gpu: string, price: number, in_stock: boolean) => ({
  ...offer(gpu, price, in_stock),
  beside: 0.0045,
  kept: 833,
});
const DEARER = [
  real('NVIDIA RTX A4500', 0.25, false),
  real('NVIDIA GeForce RTX 4090', 0.89, true),
  real('NVIDIA L4', 0.69, true),
];
const RENT_THE_L4 = 'Rent the L4 now: about $0.11, limit $0.30';

test('when only a dearer GPU is free, one press rents it, with the limit that the batch needs there', async () => {
  const { said, asked, sent } = fakeServer({ session: session({ tries: 1 }), offers: DEARER });
  open();
  const rent = await screen.findByRole('button', { name: RENT_THE_L4 });
  said.session = session({ id: 2, limit: 0.3, highest_price: 0.69 });
  await userEvent.click(rent);

  await waitFor(() => {
    expect(asked).toEqual(['POST /api/session/1/stop', 'POST /api/session']);
  });
  const { name, ...glass } = PRESETS[0] ?? {};
  expect(sent.get('POST /api/session')).toEqual({
    limit: 0.3,
    highest_price: 0.69,
    tracks: [{ preset: name, ...glass, count: 2 }],
  });
  expect(await screen.findByText('of $0.30')).toBeDefined();
});

test.each([
  ['whose price is', 0.65, {}], // its limit of $0.30 is not
  ['where the batch needs a limit that is', 0.7, { kept: 5000 }],
])('a dearer GPU %s above the greatest amount is not offered', async (_, amount, changes) => {
  const offers = [
    real('NVIDIA RTX A4500', 0.25, false),
    { ...real('NVIDIA L4', 0.69, true), ...changes },
  ];
  fakeServer({ session: session({ tries: 1 }), offers, most: { amount, tracks: 45 } });
  open();

  await screen.findByText(/are taken now: RTX A4500\./, {}, { timeout: 4000 }); // the offers are read
  expect(screen.getByRole('button', { name: 'Give up' })).toBeDefined();
  expect(screen.queryByRole('button', { name: /^Rent the/ })).toBeNull();
});

test('a limit that is high enough for the dearer GPU stays as it was confirmed', async () => {
  const waits = session({ tries: 1, limit: 0.5 });
  const { sent } = fakeServer({ session: waits, offers: DEARER });
  open();
  const name = 'Rent the L4 now: about $0.11, limit $0.50';
  await userEvent.click(await screen.findByRole('button', { name }));

  await waitFor(() => {
    expect(sent.get('POST /api/session')).toMatchObject({ limit: 0.5, highest_price: 0.69 });
  });
});

test('when the dearer GPU is not rented after all, the batch is chosen for it, and can be reviewed', async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true; // jsdom has none
  };
  const { said, asked } = fakeServer({
    session: session({ tries: 1 }),
    offers: DEARER,
    notStarted: 'A session is running already.',
  });
  open();
  const rent = await screen.findByRole('button', { name: RENT_THE_L4 });
  said.session = null;
  await userEvent.click(rent);

  await screen.findByRole('checkbox', { name: 'Glass grid' });
  expect(await glassCount()).toBe('2');
  expect(screen.getByLabelText<HTMLInputElement>('Spend limit').value).toBe('0.30');
  expect(asked).toEqual(['POST /api/session/1/stop', 'POST /api/session']);
  await userEvent.click(review());
  expect(screen.getByLabelText<HTMLInputElement>('Highest price').value).toBe('0.69');
  expect(screen.getByRole('dialog').textContent).toContain('GPUNVIDIA L4Price$0.69 an hour');
});

test('a dearer GPU whose price has a part of a cent is rented and chosen up to the whole cent', async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true; // jsdom has none
  };
  const { said, sent } = fakeServer({
    session: session({ tries: 1 }),
    offers: [real('NVIDIA L4', 0.344, true)],
    notStarted: 'A session is running already.',
  });
  open();
  const rent = await screen.findByRole('button', { name: /^Rent the L4 now/ });
  said.session = null;
  await userEvent.click(rent);

  await screen.findByRole('checkbox', { name: 'Glass grid' });
  expect(sent.get('POST /api/session')).toMatchObject({ limit: 0.25, highest_price: 0.35 });
  await userEvent.click(review());
  expect(screen.getByLabelText<HTMLInputElement>('Highest price').value).toBe('0.35');
  expect(screen.getByRole('dialog').textContent).toContain('GPUNVIDIA L4Price$0.35 an hour');
});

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

test('that a stop failed is not said any more once no GPU was free, when one is rented after all', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { said } = fakeServer({ session: session({ tries: 0 }) });
  open();
  const stop = await screen.findByRole('button', { name: 'Stop now' });
  said.gone = true;
  await userEvent.click(stop);
  const failed = 'Syntone did not answer. Press it again.';
  expect(await screen.findByText(failed)).toBeDefined();

  Object.assign(said, { gone: false, session: session({ tries: 1 }) });
  await pass(2000);
  await screen.findByRole('button', { name: 'Give up' });
  said.session = RUNNING;
  await pass(2000);
  await screen.findByRole('button', { name: 'Stop now' });
  expect(screen.queryByText(failed)).toBeNull();
});

const NOT_CONFIRMED = { unconfirmed: true, asking: false, why: null, should_have_stopped: false };

test.each([
  ['Stop now', { session: RUNNING }],
  ['Give up', { session: session({ tries: 1 }) }],
  ['Release again', { release: NOT_CONFIRMED }],
])(
  'a browser without the key is told at %s where the key is, for no press can help',
  async (name, says) => {
    const withoutKey = 'This browser does not have the key. Open Syntone by the link.';
    const { said } = fakeServer({ ...says, withoutKey });
    open();
    const button = await screen.findByRole('button', { name });

    await userEvent.click(button);

    expect(await screen.findByText(withoutKey)).toBeDefined();
    expect(screen.queryByText(/did not answer/)).toBeNull();
    // The link was opened in another tab of this browser.
    said.withoutKey = null;
    await userEvent.click(button);
    await waitFor(() => {
      expect(screen.queryByText(withoutKey)).toBeNull();
    });
  },
);

test('a stop that ran into trouble with the library says which, until the session is seen to end', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { said, asked } = fakeServer({ session: RUNNING });
  open();
  const stop = await screen.findByRole('button', { name: 'Stop now' });

  said.trouble = 'The disk of the music folder /music is full. Make room on it.';
  fireEvent.click(stop);
  await pass(0);

  expect(screen.getByText(said.trouble)).toBeDefined();
  expect(screen.queryByText(/did not answer/)).toBeNull();
  expect(asked).toEqual(['POST /api/session/1/stop']);
  said.session = { ...RUNNING, ending: 'stopped' };
  said.trouble = null;
  await pass(2000);
  expect(screen.getByText('Releasing the GPU.')).toBeDefined();
  expect(screen.queryByRole('alert')).toBeNull();
});

const ENDED = session({
  ...RUNNING,
  state: 'released',
  over: true,
  released_at: new Date(2026, 11, 25, 14, 21).toISOString(),
  tracks: [track(1, { state: 'made', is_new: true }), track(2, { state: 'not made' })],
});
const MADE = [track(1, { state: 'made' }), track(2, { state: 'made' })];
const NEW = MADE.map((track) => ({ ...track, is_new: true }));
const RELEASED = 'Released at 14:21. Final cost $0.03.';
const NOTHING_RENTED = 'None was rented. Nothing was charged.';
const kept = (count: string) => `${count}, copied to the library and waiting for an audition.`;
const DELETED = { state: 'made', name: null } as const;

/** What the summary says, line by line. */
const lines = (summary: HTMLElement) =>
  [...summary.querySelectorAll('h2, dt, dd, button')].map((line) => line.textContent);

/** Two more are new, of a session before it. */
const OLD = 2;

test.each<[Partial<Session>, 'alert' | 'status', string[]]>([
  [
    { ending: 'done', tracks: MADE },
    'status',
    ['Done', 'Kept', '2 tracks, copied to the library.', 'GPU', RELEASED, 'Make more'],
  ],
  [
    { ending: 'done', tracks: [track(1, { state: 'made' }), track(2, DELETED)] },
    'status',
    ['Done', 'Kept', '1 track, copied to the library. 1 more was deleted since.', 'GPU'].concat([
      RELEASED,
      'Make more',
    ]),
  ],
  [
    { ending: 'stopped', tracks: [...NEW, track(3, DELETED), track(4, DELETED), track(5)] },
    'status',
    ['Stopped', 'Kept', `${kept('2 tracks')} 2 more were deleted since.`, 'GPU', RELEASED].concat([
      'Audition 3 tracks',
      'Make the missing 1',
    ]),
  ],
  [
    { ending: 'done', tracks: [track(1, DELETED)] },
    'status',
    ['Done', 'Kept', 'None. 1 track was made, and deleted since.', 'GPU', RELEASED, 'Make more'],
  ],
  [
    { ending: 'done', tracks: [track(1, DELETED), track(2, DELETED)] },
    'status',
    ['Done', 'Kept', 'None. 2 tracks were made, and deleted since.', 'GPU', RELEASED].concat(
      'Make more',
    ),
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
    ].concat(['GPU', RELEASED, 'Audition 3 tracks', 'Make the missing 1']),
  ],
  [
    // Its audio is there, and the next start measures it: it is not one to pay for again.
    {
      ending: 'done',
      why: 'Track 2 is copied, but could not be measured yet.',
      tracks: [track(1, { state: 'made' }), track(2, { state: 'measuring' })],
    },
    'alert',
    ['Done', 'What failed', 'Track 2 is copied, but could not be measured yet.', 'Kept'].concat([
      '1 track, copied to the library.',
      'GPU',
      RELEASED,
      'Make more',
    ]),
  ],
  [
    { ending: 'stopped' },
    'status',
    ['Stopped', 'Kept', kept('1 track'), 'GPU', RELEASED].concat([
      'Audition 3 tracks',
      'Make the missing 1',
    ]),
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
      'Audition 3 tracks',
      'Make the missing 1',
    ]),
  ],
  [
    {
      ending: 'failed',
      why: 'The model ran out of memory.',
      tracks: [track(1, { state: 'made', is_new: true }), track(2, { state: 'failed' })],
    },
    'alert',
    ['Failed on track 2 of 2', 'What failed', 'The model ran out of memory.', 'Kept'].concat([
      kept('1 track'),
      'GPU',
      RELEASED,
      'Audition 3 tracks',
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
  const session = { ...ENDED, ...changes };
  const isNew = session.tracks.some(({ is_new }) => is_new);
  fakeServer({ session, new_tracks: isNew ? 1 + OLD : 0 });
  open();

  const summary = await screen.findByRole('region', { name: words[0] });
  expect(lines(summary)).toEqual(words);
  expect(within(summary).getByRole(role).textContent).toContain(words[0]);
});

test('a cost that is not known is nowhere said to be none', async () => {
  const unknown = { price: null, gpu: null, cost: 0, maybe_rented: true };
  const { said } = fakeServer({
    session: { ...ENDED, ending: 'quit', ...unknown },
    new_tracks: 1,
  });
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

const audition = () => screen.findByRole('main', { name: 'Audition' });

test('of the tracks that were kept it says how many are not judged yet', async () => {
  const tracks = [...NEW, track(3, { state: 'made' }), track(4, { state: 'failed' })];
  fakeServer({ session: { ...ENDED, ending: 'failed', tracks }, new_tracks: 2 });
  open();

  const words = '3 tracks, copied to the library, 2 of them waiting for an audition.';
  expect(await screen.findByText(words)).toBeDefined();
  expect(screen.getByRole('button', { name: 'Audition 2 tracks' })).toBeDefined();
});

test('one that is new is one track to audition', async () => {
  fakeServer({ session: { ...ENDED, ending: 'stopped' }, new_tracks: 1 });
  open();

  expect(await screen.findByRole('button', { name: 'Audition 1 track' })).toBeDefined();
});

test('Audition leaves the summary, and what is missing is chosen then', async () => {
  const { asked } = fakeServer({ session: { ...ENDED, ending: 'stopped' }, new_tracks: 1 });
  open();
  await userEvent.click(await screen.findByRole('button', { name: 'Audition 1 track' }));

  expect(await audition()).toBeDefined();
  expect(asked).toEqual(['POST /api/session/1/seen']);
  expect(await stateOf('GPU released $0.03 spent')).toBeDefined(); // until it is judged
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Audition' }));

  await userEvent.click(screen.getByRole('link', { name: 'Make' }));
  expect(await glassCount()).toBe('1');
});

test('a session that made every track goes on into the audition by itself, once', async () => {
  const said = await rent({ ...ENDED, over: false, ending: 'done', tracks: NEW });
  expect(screen.getByText('Measuring what was copied.')).toBeDefined();
  expect(screen.getByRole('main', { name: 'Make' })).toBeDefined(); // not while they are measured

  Object.assign(said, { session: { ...ENDED, ending: 'done', tracks: NEW }, new_tracks: 2 });
  await waitFor(audition, { timeout: 4000 });
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Audition' }));

  await userEvent.click(screen.getByRole('link', { name: 'Make' }));
  const box = await screen.findByRole<HTMLInputElement>('checkbox', { name: 'Glass grid' });
  expect(box.checked).toBe(false); // all of the batch was made
  expect(screen.getByRole('main', { name: 'Make' })).toBeDefined();
});

test('a session whose end cannot be written says why, and not that it measures', async () => {
  const why =
    'The GPU is released, but the end of the session cannot be written: database or disk is full. Syntone tries again by itself.';
  const released = { ...ENDED, over: false, ending: 'done' as const, tracks: NEW };
  const { said } = fakeServer({ session: { ...released, why_not_over: why } });
  open();

  const notice = await screen.findByRole('region', { name: 'The end cannot be written' });
  expect(within(notice).getByRole('alert').textContent).toContain(why);
  expect(notice.dataset.kind).toBe('danger');
  expect(screen.queryByText('Measuring what was copied.')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Stop now' })).toBeNull();

  said.session = released;
  expect(
    await screen.findByText('Measuring what was copied.', {}, { timeout: 4000 }),
  ).toBeDefined();
  expect(screen.queryByRole('region', { name: 'The end cannot be written' })).toBeNull();
});

test('it waits for Make to be opened, and takes no other page away', async () => {
  const { asked } = fakeServer({
    session: { ...ENDED, ending: 'done', tracks: NEW },
    new_tracks: 2,
  });
  open('/library');
  expect(await stateOf('GPU released $0.03 spent')).toBeDefined();
  expect(screen.getByRole('main', { name: 'Library' })).toBeDefined();
  expect(asked).toEqual([]);

  const link = screen.getByRole('link', { name: 'Make' });
  await userEvent.click(link);
  expect(await audition()).toBeDefined();
  expect(asked).toEqual(['POST /api/session/1/seen']);
  expect(document.activeElement).toBe(link);
});

test.each<[string, Partial<Session>, string]>([
  ['none of its tracks is new any more', { ending: 'done', tracks: MADE }, 'Done'],
  [
    'something went wrong all the same',
    { ending: 'quit', why: 'Syntone ended.', tracks: NEW },
    'Syntone was quit',
  ],
])('the summary stays when %s', async (_, changes, title) => {
  const { said, asked } = fakeServer({ session: { ...ENDED, ...changes }, new_tracks: 2 });
  open();

  expect(await screen.findByRole('region', { name: title })).toBeDefined();
  expect(screen.getByRole('button', { name: 'Audition 2 tracks' })).toBeDefined();
  // A verdict that is taken back elsewhere takes the summary from nobody who reads it.
  said.session = { ...ENDED, ...changes, tracks: NEW };
  await waitFor(
    () => {
      expect(screen.getAllByText('new')).toHaveLength(2);
    },
    { timeout: 4000 },
  );
  expect(screen.getByRole('region', { name: title })).toBeDefined();
  expect(asked).toEqual([]);
});

test('when the audition cannot be opened by itself, the summary says why and has its button', async () => {
  const { said } = fakeServer({
    session: { ...ENDED, ending: 'done', tracks: NEW },
    new_tracks: 2,
    refusal: 'Not now.',
  });
  open();

  expect(await screen.findByText('The summary was not left. Not now.')).toBeDefined();
  said.refusal = null;
  await userEvent.click(screen.getByRole('button', { name: 'Audition 2 tracks' }));
  expect(await audition()).toBeDefined();
});

test('while tracks are new, choosing has the way back to the audition', async () => {
  const seen = { ...ENDED, ending: 'stopped' as const, seen: true };
  const { said, asked } = fakeServer({ session: seen, new_tracks: 3 });
  open();
  await userEvent.click(await screen.findByRole('checkbox', { name: 'Glass grid' }));
  const notice = within(screen.getByRole('region', { name: '3 tracks are new' }));
  await userEvent.click(notice.getByRole('button', { name: 'Audition 3 tracks' }));

  expect(await audition()).toBeDefined();
  expect(asked).toEqual([]);
  await userEvent.click(screen.getByRole('link', { name: 'Make' }));
  expect(await glassCount()).toBe('1'); // what was chosen still is
  expect(screen.getByRole('region', { name: '3 tracks are new' })).toBeDefined();
  screen.getByRole('button', { name: 'Audition 3 tracks' }).focus();
  said.new_tracks = 1;
  expect(
    await screen.findByRole('region', { name: '1 track is new' }, { timeout: 4000 }),
  ).toBeDefined();
  said.new_tracks = 0;
  await waitFor(
    () => {
      expect(screen.queryByText('1 track is new')).toBeNull();
    },
    { timeout: 4000 },
  );
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Presets' }));
});

test('Make more on the audition leads to choosing, with what was missing', async () => {
  fakeServer({
    session: { ...ENDED, ending: 'stopped', tracks: [...NEW, track(3, { state: 'not made' })] },
    new_tracks: 1,
    audition: [auditioned('a', 'kept')],
  });
  open();
  await userEvent.click(await screen.findByRole('button', { name: 'Audition 1 track' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Make more' }));

  expect(await glassCount()).toBe('1');
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Presets' }));
});

const MADE_IN = {
  made: 6,
  clock: 668.4,
  cost: 0.0348,
  released_at: new Date(2026, 11, 25, 14, 21).toISOString(),
};
test.each([
  [MADE_IN, '6 tracks made in 11:08 for $0.04. GPU released at 14:21.'],
  [{ ...MADE_IN, made: 1 }, '1 track made in 11:08 for $0.04. GPU released at 14:21.'],
  [{ ...MADE_IN, cost: null, released_at: null }, '6 tracks made in 11:08, cost not known.'],
])('the audition says what the session made and cost: %o', async (made, words) => {
  fakeServer({ audition: [auditioned('a')], made });
  open('/make/audition');

  expect(await screen.findByText(words)).toBeDefined();
});

test('there is no Make more on the audition while a track is new', async () => {
  fakeServer({ audition: [auditioned('a', 'kept'), auditioned('b')] });
  open('/make/audition');

  expect(await screen.findByText('1 of 2 heard')).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Make more' })).toBeNull();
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
    release: NOT_CONFIRMED,
    session: { ...RUNNING, state: 'unconfirmed', ending: 'done' },
  });
  open('/library');
  await userEvent.click(await stateOf('Release not confirmed'));

  const notice = within(screen.getByRole('region', { name: 'Release not confirmed' }));
  expect(notice.getByRole('alert').textContent).toBe(
    'Release not confirmed' +
      'The provider has not confirmed that the GPU is released. It may still be rented and cost money.' +
      'Syntone tries again by itself, after longer and longer pauses. Release again tries now. ' +
      'Keep the lid open: while this computer sleeps, nothing is tried.',
  );
  expect(screen.queryByText(LID)).toBeNull(); // the notice says it, of what is tried now
  expect(screen.queryByRole('button', { name: 'Stop now' })).toBeNull();
  said.release = { ...NOT_CONFIRMED, asking: true };
  await userEvent.click(notice.getByRole('button', { name: 'Release again' }));

  expect(asked).toEqual(['POST /api/release']);
  await userEvent.keyboard('{Enter}');
  expect(asked).toHaveLength(1); // it waits, and keeps the focus
  expect(document.activeElement).toBe(notice.getByRole('button', { name: 'Release again' }));
  expect(notice.getByText('Asking the provider.')).toBeDefined();
});

test('Release again keeps the focus while Syntone tries by itself, and the heading has it once it is gone', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const unconfirmed: Session = { ...RUNNING, state: 'unconfirmed', ending: 'done' };
  const { said } = fakeServer({ release: NOT_CONFIRMED, session: unconfirmed });
  open();
  const again = await screen.findByRole('button', { name: 'Release again' });
  again.focus();

  said.release = { ...NOT_CONFIRMED, asking: true };
  await pass(2000);
  expect(await screen.findByText('Asking the provider.')).toBeDefined();
  expect(document.activeElement).toBe(again);

  said.release = { ...NOT_CONFIRMED, unconfirmed: false };
  said.session = { ...unconfirmed, state: 'released', why_not_over: 'The disk is full.' };
  await pass(2000);
  await screen.findByRole('region', { name: 'The end cannot be written' });
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Session' }));
});

const AWAY = 'The music folder /music is not there. Connect its disk, or put the folder back.';

test('a release that ran into trouble with the library says which, until that is over', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { said } = fakeServer({ release: NOT_CONFIRMED });
  open();
  const again = await screen.findByRole('button', { name: 'Release again' });
  const notice = within(screen.getByRole('region', { name: 'Release not confirmed' }));

  said.trouble = AWAY;
  fireEvent.click(again);
  await pass(0);

  expect(notice.getByText(AWAY)).toBeDefined();
  await pass(2000);
  expect(await stateOf('Release not confirmed')).toBeDefined();
  expect(notice.getByText(AWAY)).toBeDefined();
  said.trouble = null;
  await pass(2000);
  expect(screen.queryByText(AWAY)).toBeNull();
});

test('a release that is not confirmed is said, and can be asked for, while the library is in trouble', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { said, asked } = fakeServer({ session: RUNNING });
  open();
  await screen.findByRole('list', { name: 'Session' });
  const why = 'The GPU is not released: RunPod gave no answer.';

  said.trouble = AWAY;
  said.release = { ...NOT_CONFIRMED, why };
  await pass(3000);

  expect(screen.getByText(`${AWAY} This is what it said last.`)).toBeDefined();
  const notice = within(screen.getByRole('region', { name: 'Release not confirmed' }));
  expect(notice.getByText(why)).toBeDefined();
  expect(await stateOf('Release not confirmed')).toBeDefined();
  fireEvent.click(notice.getByRole('button', { name: 'Release again' }));
  await pass(0);
  expect(asked).toEqual(['POST /api/release']);

  said.release = { ...NOT_CONFIRMED, unconfirmed: false };
  await pass(3000);
  expect(screen.queryByRole('region', { name: 'Release not confirmed' })).toBeNull();
  expect(await stateOf('GPU unknown the session cannot be read')).toBeDefined();
});

test('a page that is opened while the library is in trouble says that a release is not confirmed', async () => {
  const { asked } = fakeServer({ trouble: AWAY, release: NOT_CONFIRMED });
  open();

  const again = await screen.findByRole('button', { name: 'Release again' });
  expect(screen.getByText(AWAY)).toBeDefined();
  expect(await stateOf('Release not confirmed')).toBeDefined();
  await userEvent.click(again);
  expect(asked).toEqual(['POST /api/release']);
});

test('on a page that is opened while the library is in trouble, the page has the focus once Release again is gone', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { said } = fakeServer({ trouble: AWAY, release: NOT_CONFIRMED });
  open();
  const again = await screen.findByRole('button', { name: 'Release again' });
  again.focus();
  await userEvent.keyboard('{Enter}');
  said.release = { ...NOT_CONFIRMED, asking: true };
  await pass(2000);
  expect(await screen.findByText('Asking the provider.')).toBeDefined();
  expect(document.activeElement).toBe(again);

  said.release = { ...NOT_CONFIRMED, unconfirmed: false };
  await pass(2000);
  await waitFor(() => {
    expect(screen.queryByRole('button', { name: 'Release again' })).toBeNull();
  });
  const page = screen.getByRole('main', { name: 'Make' });
  expect(document.activeElement).toBe(page); // it has no heading until the news come

  said.trouble = null;
  await pass(2000);
  await screen.findByRole('heading', { name: 'Presets' });
  expect(document.activeElement).toBe(page);
});

test('Release again keeps the focus and its press when the library is back, and the session with it', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { said, asked } = fakeServer({
    trouble: AWAY,
    release: NOT_CONFIRMED,
    session: { ...RUNNING, state: 'unconfirmed', ending: 'done' },
  });
  open();
  const again = await screen.findByRole('button', { name: 'Release again' });
  again.focus();

  said.trouble = null;
  await pass(2000);
  await screen.findByRole('list', { name: 'Session' });
  expect(screen.getByRole('button', { name: 'Release again' })).toBe(again);
  expect(document.activeElement).toBe(again);
  await userEvent.keyboard('{Enter}');
  expect(asked).toEqual(['POST /api/release']);
});

test('where the key is stays said at Release again when the library is whole again, for that is not what helps', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const withoutKey = 'This browser does not have the key. Open Syntone by the link.';
  const { said } = fakeServer({ trouble: AWAY, release: NOT_CONFIRMED, withoutKey });
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Release again' }));
  await pass(0);
  expect(screen.getByText(withoutKey)).toBeDefined();
  expect(screen.getByText(AWAY)).toBeDefined();

  said.trouble = null;
  await pass(2000);

  expect(screen.queryByText(AWAY)).toBeNull();
  expect(screen.getByText(withoutKey)).toBeDefined();
});

test('why a release is not confirmed is said, and when the GPU should have stopped itself', async () => {
  const why = 'The GPU is not released: RunPod gave no answer.';
  const { said } = fakeServer({ release: { ...NOT_CONFIRMED, why } });
  open();

  const notice = within(await screen.findByRole('region', { name: 'Release not confirmed' }));
  expect(notice.getByRole('alert').textContent).toContain(`cost money.${why}Syntone tries again`);

  said.release = { ...NOT_CONFIRMED, why, should_have_stopped: true };

  const stopped =
    'By now the GPU should have stopped itself, as its limit is spent. ' +
    'Syntone goes on trying to delete it, at least every 5 minutes. Release again tries now.';
  expect(await notice.findByText(stopped, {}, { timeout: 4000 })).toBeDefined();
  expect(notice.getByRole('alert').textContent).toContain(why);
  expect(notice.queryByText(/Syntone tries again by itself/)).toBeNull();
  expect(notice.queryByText(/the lid/)).toBeNull();
});

test('nothing is rented while the release of an earlier GPU is not confirmed', async () => {
  fakeServer({ release: NOT_CONFIRMED });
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

test('trouble with the library is told in the words of the server, until it is over', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { said } = fakeServer({ session: RUNNING });
  open();
  await screen.findByRole('list', { name: 'Session' });

  said.trouble = AWAY;
  await pass(2000);

  expect(screen.getByRole('alert').textContent).toBe(`${AWAY} This is what it said last.`);
  expect(await stateOf('GPU unknown the session cannot be read')).toBeDefined();
  expect(screen.queryByText(/does not answer/)).toBeNull();
  said.trouble = null;
  await pass(2000);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(await stateOf('GPU running 6:14 · $0.03 of $0.25')).toBeDefined();
});

test('with no news yet there is only what is wrong with the library', async () => {
  fakeServer({ trouble: AWAY });
  open();

  expect((await screen.findByRole('alert')).textContent.trim()).toBe(AWAY);
});

test('a server that answers with an error did answer', async () => {
  fakeServer({ broken: '/api/session' });
  open();

  expect(await screen.findByText('Syntone answered with the error 500.')).toBeDefined();
  expect(await stateOf('GPU unknown the session cannot be read')).toBeDefined();
});

test('before the first answer the pill does not say what the GPU does', async () => {
  fakeServer();
  open('/listen');

  expect(screen.getByRole('link', { name: 'GPU unknown no answer yet' })).toBeDefined();
  expect(await stateOf('GPU idle nothing rented')).toBeDefined();
});

test.each([
  ['does not answer', { gone: true }, /^Syntone does not answer/],
  ['cannot say anything of it', { broken: '/api/session' }, /^Syntone answered with the error 500/],
])('a release that was not confirmed stays in sight when Syntone %s', async (_, how, words) => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { said } = fakeServer({ release: NOT_CONFIRMED });
  open();
  await stateOf('Release not confirmed');

  Object.assign(said, how);
  await pass(2000);

  expect(screen.getByText(words)).toBeDefined();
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

test('a scenario that the server did not take says why, and the one before stays', async () => {
  const { said } = fakeServer({ practice: true });
  open();
  const practice = within(await screen.findByRole('group', { name: 'Practice' }));
  const normal = await practice.findByRole<HTMLInputElement>('radio', { name: 'A normal run' });

  said.broken = '/api/practice';
  await userEvent.click(practice.getByRole('radio', { name: 'A track fails' }));

  const why = await practice.findByRole('alert');
  expect(why.textContent).toBe('Syntone answered with the error 500.');
  expect(normal.checked).toBe(true);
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
