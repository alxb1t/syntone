import { act, cleanup, fireEvent, render as renderAlone, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { Like, NotForMe, QuestionProvider } from '.';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const render = (parts: ReactNode) => renderAlone(parts, { wrapper: QuestionProvider });
/** With the mouse: a browser counts its clicks. */
const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }), { detail: 1 });
/** As a key does it, or a screen reader, which may press what has not the focus. */
const pressByKey = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }), { detail: 0 });
const after = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};
const armed = () => screen.queryByRole('button', { name: 'Remove?' }) !== null;

test('like says whether it is on, and asks for the other when pressed', () => {
  const onChange = vi.fn();
  const { rerender } = render(<Like liked={false} onChange={onChange} />);
  expect(screen.getByRole('button', { name: 'Like', pressed: false })).toBeTruthy();
  press('Like');
  expect(onChange).toHaveBeenLastCalledWith(true);

  rerender(<Like liked onChange={onChange} />);
  expect(screen.getByRole('button', { name: 'Like', pressed: true })).toBeTruthy();
  press('Like');
  expect(onChange).toHaveBeenLastCalledWith(false);
});

test('not for me arms on the first press and removes on the second', () => {
  const onRemove = vi.fn();
  render(<NotForMe track="one" onRemove={onRemove} />);

  press('Not for me');
  expect(armed()).toBe(true);
  expect(onRemove).not.toHaveBeenCalled();

  press('Remove?');
  expect(onRemove).toHaveBeenCalledExactlyOnceWith('one');
  expect(armed()).toBe(false);
});

test('in a list not for me says of which track, at both steps', () => {
  render(<NotForMe track="one" name="Harbor Lamp" onRemove={vi.fn()} />);
  press('Not for me Harbor Lamp');
  expect(screen.getByRole('button', { name: 'Remove? Harbor Lamp' }).textContent).toBe('Remove?');
});

test('asked with the mouse, not for me disarms after 4 seconds', () => {
  render(<NotForMe track="one" onRemove={vi.fn()} />);
  press('Not for me');

  after(3999);
  expect(armed()).toBe(true);
  after(1);
  expect(armed()).toBe(false);
});

test('asked by key, the question stands for as long as the focus stays on it', () => {
  const onRemove = vi.fn();
  render(
    <>
      <NotForMe track="one" onRemove={onRemove} />
      <button>other</button>
    </>,
  );
  screen.getByRole('button', { name: 'Not for me' }).focus();
  pressByKey('Not for me');
  after(60_000);
  expect(armed()).toBe(true);

  act(() => {
    screen.getByRole('button', { name: 'other' }).focus();
  });
  expect(armed()).toBe(false);

  pressByKey('Not for me');
  after(60_000);
  pressByKey('Remove?');
  expect(onRemove).toHaveBeenCalledExactlyOnceWith('one');
});

test('a screen reader may press what has not the focus: then it gets it, so that leaving it ends the question', () => {
  render(<NotForMe track="one" onRemove={vi.fn()} />);
  pressByKey('Not for me');
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Remove?' }));
  act(() => {
    screen.getByRole('button').blur();
  });
  expect(armed()).toBe(false);
});

test('the question is still there when the window is left and come back to', () => {
  render(<NotForMe track="one" onRemove={vi.fn()} />);
  pressByKey('Not for me');
  // The window loses the focus, and in it the button keeps it.
  fireEvent.blur(screen.getByRole('button'));
  expect(armed()).toBe(true);
});

test('the question is read out from a status that is there before it, and again when it is asked again', () => {
  render(<NotForMe track="one" name="Harbor Lamp" onRemove={vi.fn()} />);
  const status = screen.getByRole('status');
  expect(status.textContent).toBe('');
  for (const ask of [press, pressByKey]) {
    ask('Not for me Harbor Lamp');
    expect(status.textContent).toBe('Remove? Harbor Lamp');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(status.textContent).toBe('');
  }
});

test('where the button does not say the track, the question that is read out does', () => {
  render(<NotForMe track="one" about="Harbor Lamp" onRemove={vi.fn()} />);
  press('Not for me');
  expect(screen.getByRole('status').textContent).toBe('Remove? Harbor Lamp');
  expect(armed()).toBe(true);
});

test('one status is enough for all: the question that is asked last is what it says', () => {
  render(
    <>
      <NotForMe track="one" about="Harbor Lamp" onRemove={vi.fn()} />
      <NotForMe track="one" name="Harbor Lamp" onRemove={vi.fn()} />
      <NotForMe track="two" name="Thin Wire" onRemove={vi.fn()} />
    </>,
  );
  const said = () => screen.getByRole('status').textContent;
  press('Not for me Thin Wire');
  expect(said()).toBe('Remove? Thin Wire');
  press('Not for me');
  expect(said()).toBe('Remove? Harbor Lamp');
  press('Not for me Harbor Lamp');
  expect(said()).toBe('Remove? Harbor Lamp');
  press('Remove? Harbor Lamp');
  expect(said()).toBe('');
});

test('not for me gets its whole 4 seconds each time it is armed', () => {
  render(<NotForMe track="one" onRemove={vi.fn()} />);
  press('Not for me');
  after(3000);
  fireEvent.keyDown(document.body, { key: 'Escape' });
  press('Not for me');

  after(3000);
  expect(armed()).toBe(true);
});

test('not for me disarms on Esc, wherever the focus is', () => {
  render(<NotForMe track="one" onRemove={vi.fn()} />);
  press('Not for me');

  fireEvent.keyDown(document.body, { key: 'a' });
  expect(armed()).toBe(true);
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(armed()).toBe(false);
});

test('not for me disarms on any other click, also one that goes no further', () => {
  render(
    <>
      <NotForMe track="one" onRemove={vi.fn()} />
      <p>elsewhere</p>
      <button
        onClick={(event) => {
          event.stopPropagation();
        }}
      >
        other
      </button>
    </>,
  );
  for (const other of [screen.getByText('elsewhere'), screen.getByText('other')]) {
    press('Not for me');
    expect(armed()).toBe(true);
    fireEvent.click(other);
    expect(armed()).toBe(false);
  }
});

test.each([
  ['with the mouse', press],
  ['by key', pressByKey],
])('not for me, pressed %s, never removes a track it was not armed for', (_, press) => {
  const onRemove = vi.fn();
  const { rerender } = render(<NotForMe track="one" onRemove={onRemove} />);
  press('Not for me');

  rerender(<NotForMe track="two" onRemove={onRemove} />);
  expect(armed()).toBe(false);
  press('Not for me');
  expect(onRemove).not.toHaveBeenCalled();
  expect(armed()).toBe(true);
});

test('a double click is the first step, and not both', () => {
  const onRemove = vi.fn();
  render(<NotForMe track="one" onRemove={onRemove} />);
  const button = screen.getByRole('button');
  fireEvent.click(button, { detail: 1 });
  fireEvent.click(button, { detail: 2 });
  expect(onRemove).not.toHaveBeenCalled();
  expect(armed()).toBe(true);
  fireEvent.click(button, { detail: 1 });
  expect(onRemove).toHaveBeenCalledOnce();
});

test('a key held down arms not for me and does not go on to remove', () => {
  render(<NotForMe track="one" onRemove={vi.fn()} />);
  const button = screen.getByRole('button');

  // A browser presses the button again for each repeat of Enter, unless the key is refused.
  expect(fireEvent.keyDown(button, { key: 'Enter' })).toBe(true);
  expect(fireEvent.keyDown(button, { key: 'Enter', repeat: true })).toBe(false);
});
