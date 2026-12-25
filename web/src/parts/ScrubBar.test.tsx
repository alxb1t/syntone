import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { ScrubBar } from '.';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const onSeek = vi.fn();
beforeEach(() => onSeek.mockReset());

/** A bar at 0:52 of 4:57, and how it is drawn again, at another place or for another track. */
function open() {
  const drawn = (place: number, track: string) => (
    <ScrubBar track={track} name={track} place={place} length={297.4} onSeek={onSeek} />
  );
  const { rerender, unmount } = render(drawn(52, 'Thin Wire'));
  const at = (place: number, track = 'Thin Wire') => {
    rerender(drawn(place, track));
  };
  return { at, unmount };
}

const bar = () => screen.getByRole<HTMLInputElement>('slider');
const text = () => document.body.textContent;
const drag = (to: number) => fireEvent.change(bar(), { target: { value: String(to) } });
const pass = (time: number) => {
  act(() => {
    vi.advanceTimersByTime(time);
  });
};

test('it says where the track is, and how long it is', () => {
  const { at } = open();
  expect(screen.getByRole('slider', { name: 'Position in Thin Wire' })).toBe(bar());
  expect(text()).toBe('0:524:57');
  expect([bar().value, bar().min, bar().max]).toEqual(['52', '0', '297']);
  expect(bar().getAttribute('aria-valuetext')).toBe('0:52 of 4:57');
  at(53);
  expect(text()).toBe('0:534:57');
});

test('while it is dragged the time follows the thumb, and it seeks once, when the drag rests', () => {
  const { at } = open();
  for (const to of [80, 100, 120, 121]) {
    drag(to);
    pass(50);
    at(53); // the track goes on meanwhile
    expect(bar().value).toBe(String(to));
  }
  expect(text()).toBe('2:014:57');
  expect(onSeek).not.toHaveBeenCalled();

  pass(1000);
  expect(onSeek.mock.calls).toEqual([[121]]);
  at(122);
  expect(text()).toBe('2:024:57');
});

test('when another track comes during the drag, that is not sought in, and the focus stays', () => {
  const { at } = open();
  bar().focus();
  drag(200);
  at(45, 'Second Grid');
  expect(text()).toBe('0:454:57');
  pass(1000);
  expect(onSeek).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(bar());
  at(45);
  expect(text()).toBe('0:454:57');
});

test('nothing is sought once it is gone', () => {
  const { unmount } = open();
  drag(200);
  unmount();
  pass(1000);
  expect(onSeek).not.toHaveBeenCalled();
});
