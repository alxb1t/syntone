import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';

import {
  Button,
  Count,
  Field,
  FilterChip,
  Next,
  Play,
  Previous,
  PulseControl,
  type PulseStrength,
  SelectionControl,
  Volume,
} from '.';

afterEach(cleanup);

const names = (buttons: HTMLElement[]) => buttons.map((button) => button.textContent);

test('the pulse control has its four steps, and exactly one is on', async () => {
  const asked = vi.fn();
  function Pulse() {
    const [strength, setStrength] = useState<PulseStrength>('Medium');
    return (
      <PulseControl
        strength={strength}
        onChange={(next) => {
          asked(next);
          setStrength(next);
        }}
      />
    );
  }
  render(<Pulse />);
  const on = () => names(screen.getAllByRole('button', { pressed: true }));

  expect(screen.getByRole('group', { name: 'Pulse' })).toBeTruthy();
  expect(names(screen.getAllByRole('button'))).toEqual(['Off', 'Low', 'Medium', 'High']);
  expect(on()).toEqual(['Medium']);

  for (const step of ['Off', 'High', 'Low', 'Medium']) {
    await userEvent.click(screen.getByRole('button', { name: step }));
    expect(on()).toEqual([step]);
  }

  asked.mockClear();
  await userEvent.click(screen.getByRole('button', { name: 'Medium' }));
  expect(on()).toEqual(['Medium']);
  expect(asked).not.toHaveBeenCalled();
});

test('a disabled pulse control has no step to press', () => {
  render(<PulseControl strength="Low" onChange={vi.fn()} disabled />);

  for (const step of screen.getAllByRole<HTMLButtonElement>('button')) {
    expect(step.disabled).toBe(true);
  }
});

test('count goes one by one, stops at 1 and 5, and keeps the focus there', async () => {
  function Tracks() {
    const [count, setCount] = useState(3);
    return <Count count={count} most={5} onChange={setCount} aria-label="Tracks" />;
  }
  render(<Tracks />);
  const shown = () => screen.getByRole('status').textContent;
  const fewer = screen.getByRole('button', { name: 'One fewer' });
  const more = screen.getByRole('button', { name: 'One more' });
  const isOff = (button: HTMLElement) => button.getAttribute('aria-disabled') === 'true';

  await userEvent.click(more);
  expect([shown(), isOff(fewer), isOff(more)]).toEqual(['4', false, false]);
  await userEvent.click(more);
  expect([shown(), isOff(fewer), isOff(more)]).toEqual(['5', false, true]);
  await userEvent.keyboard('{Enter}');
  expect(shown()).toBe('5');
  expect(document.activeElement).toBe(more);

  fewer.focus();
  await userEvent.keyboard('{Enter}{Enter}{Enter}{Enter}{Enter}{Enter}');
  expect([shown(), isOff(fewer), isOff(more)]).toEqual(['1', true, false]);
  expect(document.activeElement).toBe(fewer);
});

test('count ends at the most that its place names', async () => {
  const asked = vi.fn();
  const { rerender } = render(<Count count={2} most={3} onChange={asked} aria-label="Tracks" />);
  await userEvent.click(screen.getByRole('button', { name: 'One more' }));
  expect(asked.mock.calls).toEqual([[3]]);

  rerender(<Count count={3} most={3} onChange={asked} aria-label="Tracks" />);
  await userEvent.click(screen.getByRole('button', { name: 'One more' }));
  expect(asked).toHaveBeenCalledOnce();
});

test('play is named for what a press does', () => {
  const { rerender } = render(<Play playing={false} />);
  expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy();

  rerender(<Play playing />);
  expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy();
});

test('previous and next have their names and are pressed', async () => {
  const previous = vi.fn();
  const next = vi.fn();
  render(
    <>
      <Previous onClick={previous} />
      <Next onClick={next} />
    </>,
  );

  await userEvent.click(screen.getByRole('button', { name: 'Previous' }));
  expect([previous.mock.calls.length, next.mock.calls.length]).toEqual([1, 0]);
  await userEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect([previous.mock.calls.length, next.mock.calls.length]).toEqual([1, 1]);
});

test('a filter chip says whether it is on', () => {
  render(
    <>
      <FilterChip on>Calm</FilterChip>
      <FilterChip on={false}>Steady</FilterChip>
    </>,
  );

  expect(names(screen.getAllByRole('button', { pressed: true }))).toEqual(['Calm']);
  expect(names(screen.getAllByRole('button', { pressed: false }))).toEqual(['Steady']);
});

test('the selection control says what is selected and whether the picker is open', () => {
  const { rerender } = render(<SelectionControl label="Calm" count="13 tracks" open={false} />);
  expect(screen.getByRole('button', { name: 'Calm 13 tracks', expanded: false })).toBeTruthy();

  rerender(<SelectionControl label="Calm" count="13 tracks" open />);
  expect(screen.getByRole('button', { name: 'Calm 13 tracks', expanded: true })).toBeTruthy();
});

test('the volume is a slider from 0 to 100', () => {
  function Sound() {
    const [volume, setVolume] = useState(62);
    return (
      <>
        <Volume volume={volume} onChange={setVolume} />
        <p>at {volume}</p>
      </>
    );
  }
  render(<Sound />);
  const slider = screen.getByRole<HTMLInputElement>('slider', { name: 'Volume' });
  expect([slider.min, slider.max, slider.value]).toEqual(['0', '100', '62']);

  fireEvent.change(slider, { target: { value: '40' } });
  expect(screen.getByText('at 40')).toBeTruthy();
});

test('a field is typed in, and a disabled one is not', async () => {
  render(
    <>
      <Field aria-label="Tempo" defaultValue="9" />
      <Field aria-label="Length" defaultValue="5" disabled />
    </>,
  );
  const tempo = screen.getByRole<HTMLInputElement>('textbox', { name: 'Tempo' });
  const length = screen.getByRole<HTMLInputElement>('textbox', { name: 'Length' });

  await userEvent.type(tempo, '6');
  await userEvent.type(length, '6');
  expect([tempo.value, length.value]).toEqual(['96', '5']);
});

test('a button in a form does not send it, unless it is asked to', async () => {
  const sent = vi.fn((event: React.SubmitEvent) => {
    event.preventDefault();
  });
  render(
    <form onSubmit={sent}>
      <Button kind="small">Rename</Button>
      <Button kind="primary" type="submit">
        Save
      </Button>
    </form>,
  );

  await userEvent.click(screen.getByRole('button', { name: 'Rename' }));
  expect(sent).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(sent).toHaveBeenCalledOnce();
});
