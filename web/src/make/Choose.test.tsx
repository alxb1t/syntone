import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';

import { App } from '../App';
import { fakeServer, PRESETS } from './fakeServer';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function open() {
  render(
    <MemoryRouter initialEntries={['/make']}>
      <App />
    </MemoryRouter>,
  );
  await screen.findByRole('option', { name: 'Driving' }, { timeout: 4000 });
  await within(summary()).findByText(/an hour$/);
}

const summary = () => screen.getByRole('complementary', { name: 'This batch' });
const review = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Review and rent' });
const card = (name: string) => within(screen.getByRole('article', { name }));
const tick = (name: string) => userEvent.click(screen.getByRole('checkbox', { name }));
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const more = async (name: string, times = 1) => {
  for (let time = 0; time < times; time++) {
    await userEvent.click(card(name).getByRole('button', { name: 'One more' }));
  }
};
const fill = async (field: HTMLElement, words: string) => {
  await userEvent.clear(field);
  await userEvent.type(field, words);
};
const limit = () => screen.getByLabelText<HTMLInputElement>('Spend limit');
const go = async (place: string) => {
  await userEvent.click(screen.getByRole('link', { name: place }));
};

test('the summary has the figures of the design for six 5-minute tracks', async () => {
  fakeServer();
  await open();
  await tick('Glass grid');
  await more('Glass grid', 4);
  await tick('Lantern hours');

  expect(screen.getByText('2 of 2 ticked')).toBeDefined();
  expect(summary().textContent).toContain('$0.05about, for 6 tracks in about 16 min');
  expect(summary().textContent).toContain('Set-upabout 6 minMaking6 × about 1.6 min');
  expect(summary().textContent).toContain('GPURTX A4500Price$0.19 an hour');
  expect(summary().textContent).toContain('At $0.19 an hour it is reached after 79 min');
  expect(summary().textContent).toContain('Nothing is rented yet.');
  expect(review().disabled).toBe(false);
});

test('the limit is edited, and an estimate above it cannot be reviewed', async () => {
  fakeServer();
  await open();
  await tick('Glass grid');
  await fill(limit(), '0.5');
  expect(summary().textContent).toContain('it is reached after 158 min');
  expect(limit().step).toBe('0.05');
  await userEvent.tab();
  expect(limit().value).toBe('0.50');

  await more('Glass grid', 4);
  await tick('Lantern hours');
  await more('Lantern hours', 4);
  await fill(limit(), '0.08');
  expect(review().disabled).toBe(false);
  await fill(limit(), '0.07');
  expect(summary().textContent).toContain(
    'With the release, at $0.19 an hour, this batch needs a limit of $0.08.',
  );
  expect(review().disabled).toBe(true);
  await fill(screen.getByLabelText('New prompt'), 'rain');
  await press('Add to the batch');
  expect(summary().textContent).toContain('The estimate, $0.08, is over the limit of $0.07.');
  expect(review().disabled).toBe(true);
});

test('the limit is what the dearest GPU that may be taken leaves of it, before anything is rented', async () => {
  const real = { in_stock: true, beside: 0.0045, kept: 653 };
  fakeServer({
    offers: [
      { gpu: 'RTX A4500', price: 0.25, ...real },
      { gpu: 'RTX 4000 Ada', price: 0.28, ...real },
      { gpu: 'Too dear', price: 0.5, ...real },
    ],
  });
  await open();
  await tick('Glass grid');
  expect(summary().textContent).toContain(
    'At up to $0.28 an hour the GPU is released after 42 min at the latest',
  );
  expect(review().disabled).toBe(false);

  await fill(limit(), '0.05');
  expect(summary().textContent).toContain('With a slow start and the release');
  expect(summary().textContent).not.toContain('at the latest');
  expect(review().disabled).toBe(true);
});

test('without a limit nothing can be reviewed', async () => {
  fakeServer();
  await open();
  await tick('Glass grid');
  await userEvent.clear(limit());

  expect(summary().textContent).toContain('The spend limit is at least $0.05.');
  expect(review().disabled).toBe(true);
});

test('a limit above the greatest that the server names cannot be reviewed', async () => {
  fakeServer();
  await open();
  await tick('Glass grid');
  expect(limit().max).toBe('5');

  await fill(limit(), '25'); // a slip of the hand for 0.25
  expect(summary().textContent).toContain('The spend limit is at most $5.00.');
  expect(review().disabled).toBe(true);
  await userEvent.tab();
  expect(limit().value).toBe('25');

  await fill(limit(), '5');
  expect(review().disabled).toBe(false);
});

test('the greatest limit and the greatest batch are the ones that the server names', async () => {
  fakeServer({ most: { amount: 2, tracks: 6 } });
  await open();
  await tick('Glass grid');
  await more('Glass grid', 4);
  await tick('Lantern hours');
  expect(review().disabled).toBe(false);

  await more('Lantern hours');
  expect(summary().textContent).toContain('A batch has at most 6 tracks: this one has 7.');
  expect(review().disabled).toBe(true);

  await userEvent.click(card('Lantern hours').getByRole('button', { name: 'One fewer' }));
  await fill(limit(), '2.05');
  expect(limit().max).toBe('2');
  expect(summary().textContent).toContain('The spend limit is at most $2.00.');
});

test('a prompt is edited for this run only, and the saved one comes back', async () => {
  fakeServer();
  await open();
  expect(screen.queryByRole('button', { name: 'Edit for this run' })).toBeNull();
  await tick('Glass grid');
  await press('Edit for this run');

  const field = screen.getByLabelText<HTMLTextAreaElement>('Prompt for Glass grid, this run only');
  expect(document.activeElement).toBe(field);
  expect(field.value).toBe('the prompt of Glass grid');
  await fill(field, 'brighter');
  expect(card('Glass grid').getByText('Edited for this run')).toBeDefined();
  expect(card('Glass grid').getByText('The saved preset is not changed.')).toBeDefined();
  expect(summary().textContent).toContain('Glass grid, edited1 track');

  // Without its tick the edit waits.
  await tick('Glass grid');
  expect(card('Glass grid').getByText('the prompt of Glass grid')).toBeDefined();
  await tick('Glass grid');
  expect(screen.getByDisplayValue('brighter')).toBeDefined();

  await userEvent.clear(screen.getByDisplayValue('brighter'));
  expect(summary().textContent).toContain('The prompt of Glass grid is empty.');
  expect(review().disabled).toBe(true);

  await press('Back to the saved prompt');
  expect(card('Glass grid').getByText('the prompt of Glass grid')).toBeDefined();
  expect(summary().textContent).toContain('Glass grid1 track');
  expect(document.activeElement?.textContent).toBe('Edit for this run');
});

test('a preset is removed with a second press, and leaves the batch with its edit', async () => {
  const { said, asked } = fakeServer();
  await open();
  await tick('Glass grid');
  await press('Edit for this run');
  await press('Remove Glass grid');
  expect(asked).toEqual([]);
  await press('Remove? Glass grid');

  await waitFor(() => {
    expect(screen.queryByRole('article', { name: 'Glass grid' })).toBeNull();
  });
  expect(asked).toEqual(['DELETE /api/presets?name=Glass%20grid']);
  expect(said.presets).toEqual(PRESETS.slice(1));
  expect(summary().textContent).toContain('Tick a preset');
  expect(document.activeElement?.textContent).toBe('Presets');
});

test('a preset that cannot be removed stays, and it says why', async () => {
  const { said } = fakeServer();
  await open();
  said.gone = true;
  await press('Remove Glass grid');
  await press('Remove? Glass grid');

  expect(
    await card('Glass grid').findByText('It was not removed. Syntone did not answer.'),
  ).toBeDefined();
});

const words = () => screen.getByLabelText<HTMLTextAreaElement>('New prompt');
const add = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Add to the batch' });

test('a new prompt becomes a card of its own, and is taken out again', async () => {
  const { asked } = fakeServer();
  await open();
  expect(add().disabled).toBe(true);
  await fill(words(), 'rain on a roof');
  await userEvent.selectOptions(screen.getByLabelText('Category'), 'Cinematic');
  await userEvent.selectOptions(screen.getByLabelText('Mood'), 'Driving');
  await fill(screen.getByLabelText('Tempo, bpm'), '60');
  await fill(screen.getByLabelText('Length, minutes'), '10');
  await press('One more');
  await press('Add to the batch');

  const own = card('New prompt 1');
  for (const fact of ['rain on a roof', 'Cinematic', 'Driving', '60 bpm', '10 min', '2']) {
    expect(own.getByText(fact)).toBeDefined();
  }
  expect(summary().textContent).toContain('New prompt 12 tracks');
  expect(summary().textContent).toContain('Making2 × about 3.2 min');
  expect(words().value).toBe('');
  expect(document.activeElement).toBe(words());
  expect(asked).toEqual([]);

  await press('Take out New prompt 1');
  await press('Take out? New prompt 1');
  expect(screen.queryByRole('article', { name: 'New prompt 1' })).toBeNull();
  expect(review().disabled).toBe(true);
});

test.each([
  ['Tempo, bpm', '39', 'A tempo is 40 to 180 bpm.'],
  ['Length, minutes', '11', 'A length is 1 to 10 minutes.'],
])('a new prompt with a wrong number is not added: %s of %s', async (field, typed, why) => {
  fakeServer();
  await open();
  await fill(words(), 'rain');
  expect(add().disabled).toBe(false);

  await fill(screen.getByLabelText(field), typed);

  expect(screen.getByText(why)).toBeDefined();
  expect(add().disabled).toBe(true);
});

test('a new prompt is saved as a preset, which is then ticked', async () => {
  const { said, asked } = fakeServer();
  await open();
  await fill(words(), 'rain on a roof');
  await fill(screen.getByLabelText('Preset name'), ' Rain ');
  const save = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Save as a preset named' });
  expect(save.checked).toBe(true);
  await press('One more');
  await press('Add to the batch');

  expect(await screen.findByRole('article', { name: 'Rain' })).toBeDefined();
  expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Rain' }).checked).toBe(true);
  expect(summary().textContent).toContain('Rain2 tracks');
  expect(screen.queryByRole('article', { name: /New prompt/ })).toBeNull();
  expect(asked).toEqual(['POST /api/presets']);
  expect(said.presets.at(-1)).toEqual({
    name: 'Rain',
    prompt: 'rain on a roof',
    category: 'Electronic',
    mood: 'Calm',
    tempo: 80,
    length: 300,
  });
});

test('a name that is taken is never saved over: another one has to be chosen', async () => {
  const { said, asked } = fakeServer();
  await open();
  await fill(words(), 'rain');
  await userEvent.click(screen.getByRole('checkbox', { name: 'Save as a preset named' }));
  expect(screen.getByText('The preset needs a name.')).toBeDefined();
  expect(add().disabled).toBe(true);

  await fill(screen.getByLabelText('Preset name'), 'Glass grid');
  expect(screen.getByText('There is a preset named Glass grid already.')).toBeDefined();
  expect(add().disabled).toBe(true);

  // Another tab has saved one meanwhile.
  await fill(screen.getByLabelText('Preset name'), 'Rain');
  said.refusal = 'There is a preset named Rain already.';
  await press('Add to the batch');

  const refusal = 'It was not saved. There is a preset named Rain already.';
  expect(await screen.findByText(refusal)).toBeDefined();
  expect(words().value).toBe('rain');
  expect(asked).toEqual(['POST /api/presets']);
  expect(screen.queryByRole('article', { name: 'Rain' })).toBeNull();
});

test('all that is chosen is there again after another place was shown', async () => {
  fakeServer();
  await open();
  await tick('Glass grid');
  await more('Glass grid');
  await press('Edit for this run');
  await userEvent.type(screen.getByLabelText(/this run only/), ', brighter');
  await fill(words(), 'rain');
  await press('Add to the batch');
  await fill(words(), 'half a pro');
  await fill(limit(), '0.40');

  await go('Library');
  await go('Make');
  await screen.findByRole('article', { name: 'Glass grid' });

  expect(screen.getByDisplayValue('the prompt of Glass grid, brighter')).toBeDefined();
  expect(summary().textContent).toContain('Glass grid, edited2 tracksNew prompt 11 track');
  expect(words().value).toBe('half a pro');
  expect(limit().value).toBe('0.40');
});

const L4 = { gpu: 'NVIDIA L4', price: 0.69, in_stock: true, beside: 0.0045, kept: 833 };
const TOO_LOW =
  'With a slow start and the release, at $0.69 an hour, this batch needs a limit of $0.27.';

test('a limit that is too low is told above the button, and one press raises it', async () => {
  fakeServer({ offers: [L4] });
  await open();
  await tick('Glass grid');
  expect(review().disabled).toBe(true);
  const told = within(summary()).getByText(TOO_LOW);
  expect(told.compareDocumentPosition(review()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

  await press('Raise the limit to $0.30');

  expect(limit().value).toBe('0.30');
  expect(review().disabled).toBe(false);
  expect(summary().textContent).not.toContain(TOO_LOW);
  expect(screen.queryByRole('button', { name: /^Raise the limit/ })).toBeNull();
});

test('a batch that needs a limit above the greatest is told why, without a button that raises it', async () => {
  fakeServer({ offers: [L4], most: { amount: 0.25, tracks: 45 } });
  await open();
  await tick('Glass grid');

  expect(within(summary()).getByText(TOO_LOW)).toBeDefined();
  expect(screen.queryByRole('button', { name: /^Raise the limit/ })).toBeNull();
  expect(review().disabled).toBe(true);
});

test('a GPU above the highest price is told, and the price can be raised in the next step', async () => {
  fakeServer({ offers: [{ gpu: 'RTX 4090', price: 0.4, in_stock: true, beside: 0, kept: 0 }] });
  await open();
  await tick('Glass grid');

  const why =
    'No GPU costs $0.30 an hour or less. The highest price can be changed in the next step.';
  expect(summary().textContent).toContain(why);
  expect(summary().textContent).toContain('GPURTX 4090Price$0.40 an hour');
  expect(review().disabled).toBe(false);
});

/** Real time goes on, and this much passes at once. */
const later = (seconds: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(seconds * 1000);
  });
const quickTime = () => vi.useFakeTimers({ shouldAdvanceTime: true });

test('price and stock are read again while the page is open', async () => {
  quickTime();
  const { said } = fakeServer();
  await open();
  await tick('Glass grid');

  said.offers = [{ gpu: 'RTX A4500', price: 0.25, in_stock: true, beside: 0, kept: 0 }];
  await later(61);

  expect(summary().textContent).toContain('Price$0.25 an hour');
  expect(review().disabled).toBe(false);
});

test('a price that could not be read is read again soon', async () => {
  quickTime();
  const { said } = fakeServer();
  await open();
  await tick('Glass grid');

  said.gone = true;
  await later(61);
  expect(summary().textContent).toContain('The price of a GPU could not be read.');
  expect(review().disabled).toBe(true);

  said.gone = false;
  await later(6);
  expect(summary().textContent).toContain('Nothing is rented yet.');
  expect(review().disabled).toBe(false);
});

test('presets that could not be read are read again', async () => {
  quickTime();
  const { said } = fakeServer({ gone: true });
  render(
    <MemoryRouter initialEntries={['/make']}>
      <App />
    </MemoryRouter>,
  );
  said.gone = false;
  said.broken = '/api/presets';
  expect(await screen.findByText('The presets could not be read.', {}, WAIT)).toBeDefined();

  said.broken = null;
  await later(6);

  expect(screen.queryByText('The presets could not be read.')).toBeNull();
  expect(screen.getByRole('checkbox', { name: 'Glass grid' })).toBeDefined();
});

const WAIT = { timeout: 4000 };

test('a provider that was not reached is asked again soon', async () => {
  quickTime();
  const { said } = fakeServer();
  await open();
  await tick('Glass grid');

  said.why_none = 'The provider was not reached.';
  await later(61);
  expect(review().disabled).toBe(true);

  said.why_none = null;
  await later(6);
  expect(review().disabled).toBe(false);
});

/** The confirmation for one track of Glass grid. */
async function confirm() {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true; // jsdom has none
  };
  await open();
  await tick('Glass grid');
  await userEvent.click(review());
  return screen.getByRole('dialog', { name: 'Rent a GPU and make 1 track' });
}
const rent = () => screen.getByRole<HTMLButtonElement>('button', { name: /^Rent now/ });

test('a highest price that lets in a GPU too dear for the limit is lowered again where it is', async () => {
  fakeServer({
    offers: [
      { gpu: 'Usual GPU', price: 0.25, in_stock: true, beside: 0, kept: 0 },
      { gpu: 'Dear GPU', price: 0.89, in_stock: true, beside: 0, kept: 0 },
    ],
  });
  HTMLDialogElement.prototype.close = function () {
    this.open = false; // jsdom has none
  };
  await confirm();
  await press('Back');
  await more('Glass grid', 4);
  await tick('Lantern hours');
  await more('Lantern hours', 4);
  await press('Review and rent');
  expect(rent().disabled).toBe(false);

  const highest = () => screen.getByLabelText('Highest price');
  await fill(highest(), '1');
  expect(screen.getByRole('dialog').textContent).toContain(
    'The highest price also lets in a GPU at $0.89 an hour. ' +
      'With the release, this batch needs a limit of $0.35 there.',
  );
  expect(rent().disabled).toBe(true);

  await press('Back');
  expect(summary().textContent).toContain('Nothing is rented yet.');
  expect(review().disabled).toBe(false);
  await press('Review and rent');
  await fill(highest(), '0.5');
  expect(rent().disabled).toBe(false);
});

test('a highest price above the greatest that the server names rents nothing', async () => {
  fakeServer();
  const dialog = await confirm();
  const highest = within(dialog).getByLabelText<HTMLInputElement>('Highest price');
  expect(highest.max).toBe('5');

  await fill(highest, '30'); // a slip of the hand for 0.30
  expect(dialog.textContent).toContain('The highest price is at most $5.00.');
  expect(rent().disabled).toBe(true);

  await fill(highest, '0.04');
  expect(dialog.textContent).toContain('The highest price is at least $0.05.');
  expect(rent().disabled).toBe(true);
});

test('a price that changes while the confirmation is open is told there', async () => {
  quickTime();
  const { said } = fakeServer();
  const dialog = await confirm();
  await later(61);
  expect(within(dialog).queryByRole('alert')).toBeNull();

  said.offers = [{ gpu: 'RTX A4500', price: 0.28, in_stock: true, beside: 0, kept: 0 }];
  await later(61);

  expect(dialog.textContent).toContain('Price$0.28 an hour');
  expect(within(dialog).getByRole('alert').textContent).toBe(
    'The price has changed: it is $0.28 an hour now. Before, it was the RTX A4500 at $0.19 an hour.',
  );
  expect(rent().disabled).toBe(false);
});

test('a GPU that is gone while the confirmation is open is told there too', async () => {
  quickTime();
  const { said } = fakeServer();
  const dialog = await confirm();

  said.offers = [
    { gpu: 'RTX A4500', price: 0.19, in_stock: false, beside: 0, kept: 0 },
    { gpu: 'RTX 4090', price: 0.19, in_stock: true, beside: 0, kept: 0 },
  ];
  await later(61);

  expect(within(dialog).getByRole('alert').textContent).toBe(
    'It is another GPU now: the RTX 4090 at $0.19 an hour. Before, it was the RTX A4500 at $0.19 an hour.',
  );
});

test('nothing is rented while the price cannot be read', async () => {
  quickTime();
  const { said } = fakeServer();
  const dialog = await confirm();

  said.offers = [];
  said.why_none = 'The provider was not reached.';
  await later(61);

  const words = within(dialog)
    .getAllByRole('status')
    .map((status) => status.textContent);
  expect(words.filter(Boolean)).toEqual(['The provider was not reached.']);
  expect(rent().disabled).toBe(true);
});

test('when only a dearer GPU is free, the confirmation says so, and takes it at a press', async () => {
  fakeServer({
    offers: [
      { gpu: 'NVIDIA RTX A4500', price: 0.25, in_stock: false, beside: 0, kept: 0 },
      { gpu: 'NVIDIA L4', price: 0.69, in_stock: true, beside: 0, kept: 0 },
    ],
  });
  const dialog = await confirm();
  expect(dialog.textContent).toContain('GPUNVIDIA RTX A4500Price$0.25 an hour');
  expect(dialog.textContent).toContain(
    'No GPU up to this price is free now. The L4 is, at $0.69 an hour.',
  );

  await press('Pay up to $0.69 an hour');
  expect(dialog.textContent).toContain('GPUNVIDIA L4Price$0.69 an hour');
  expect(dialog.textContent).not.toContain('is free now');
  expect(rent().disabled).toBe(false);
});

test('the dearer GPU is taken with the limit that the batch needs there, and the button says it', async () => {
  fakeServer({
    offers: [{ ...L4, gpu: 'NVIDIA RTX A4500', price: 0.25, in_stock: false }, L4],
  });
  const dialog = await confirm();

  await press('Pay up to $0.69 an hour, with a limit of $0.30');

  expect(dialog.textContent).toContain('GPUNVIDIA L4Price$0.69 an hour');
  expect(dialog.textContent).toContain('$0.30limit, cannot be passed');
  expect(rent().textContent).toBe('Rent now, about $0.09, limit $0.30');
  expect(rent().disabled).toBe(false);
});

test('a price with a part of a cent is raised to the whole cent that the button says', async () => {
  const dearer = { ...L4, price: 0.344 };
  fakeServer({ offers: [dearer], most: { amount: 0.35, tracks: 45 } });
  const dialog = await confirm();

  await press('Pay up to $0.35 an hour');

  expect(within(dialog).getByLabelText<HTMLInputElement>('Highest price').value).toBe('0.35');
  expect(dialog.textContent).toContain('GPUNVIDIA L4Price$0.35 an hour');
  expect(rent().disabled).toBe(false);
});

test('the raised limit is enough for each GPU that the raised price lets in', async () => {
  const dearer = { ...L4, price: 0.344, kept: 2550 }; // alone it needs $0.30
  const beside = { ...dearer, gpu: 'NVIDIA RTX PRO 4500 Blackwell', price: 0.35, in_stock: false };
  const taken = { gpu: 'NVIDIA RTX A4500', price: 0.25, in_stock: false, beside: 0, kept: 0 };
  fakeServer({ offers: [taken, dearer, beside] });
  const dialog = await confirm();

  await press('Pay up to $0.35 an hour, with a limit of $0.35');

  expect(dialog.textContent).toContain('GPUNVIDIA L4Price$0.35 an hour');
  expect(dialog.textContent).toContain('$0.35limit, cannot be passed');
  expect(rent().disabled).toBe(false);
});

test.each([
  ['whose price is', 0.65, L4],
  ['where the batch needs a limit that is', 0.7, { ...L4, kept: 5000 }],
])('a dearer GPU %s above the greatest amount is told, but not offered', async (_, amount, gpu) => {
  const taken = { gpu: 'NVIDIA RTX A4500', price: 0.25, in_stock: false, beside: 0, kept: 0 };
  fakeServer({ offers: [taken, gpu], most: { amount, tracks: 45 } });
  const dialog = await confirm();

  expect(dialog.textContent).toContain(
    'No GPU up to this price is free now. The L4 is, at $0.69 an hour.',
  );
  expect(within(dialog).queryByRole('button', { name: /^Pay up to/ })).toBeNull();
});
