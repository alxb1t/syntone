import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { App } from '../App';

const TRACK = {
  id: 'one',
  name: 'Slow Lantern',
  category: 'Cinematic',
  mood: 'Calm',
  length: 300,
  loudness: null,
  liked: false,
};

let answerLike: (response: Response) => void;

beforeEach(async () => {
  vi.spyOn(console, 'error').mockReturnValue();
  vi.stubGlobal('fetch', (address: string) => {
    if (address === '/api/player') {
      const selection = { favourites: false, category: null, mood: null };
      const library = {
        categories: [],
        moods: [],
        tracks: [TRACK],
        not_for_me: [],
        selection,
        pulse: 'Off',
      };
      return Promise.resolve(Response.json(library));
    }
    return new Promise<Response>((resolve) => {
      answerLike = resolve;
    });
  });
  render(
    <MemoryRouter initialEntries={['/listen']}>
      <App />
    </MemoryRouter>,
  );
  await screen.findByRole('heading', { name: TRACK.name });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const isLiked = () => screen.getByRole('button', { name: 'Like' }).getAttribute('aria-pressed');

test('a like shows before the server has answered, and stays', async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Like' }));
  expect(isLiked()).toBe('true');

  await act(async () => {
    answerLike(new Response(null, { status: 204 }));
    await new Promise(setImmediate);
  });
  expect(isLiked()).toBe('true');
});

test('a like that the server could not save goes away again', async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Like' }));
  await act(async () => {
    answerLike(new Response(null, { status: 500 }));
    await new Promise(setImmediate);
  });
  expect(isLiked()).toBe('false');
});
