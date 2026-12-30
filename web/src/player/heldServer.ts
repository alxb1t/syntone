/** For tests: a server that answers when the test says so. */

import { vi } from 'vitest';

import { fakeTrack } from './fakeTrack';
import type { Library } from './library';
import { Player } from './player';

export const ALL = { favourites: false, category: null, mood: null };

export class HeldServer {
  /** What it has now. */
  saved: Library = {
    categories: ['Electronic', 'Classical'].map((name) => ({ name, hue: 0 })),
    moods: ['Calm', 'Steady'],
    tracks: [fakeTrack('a')],
    not_for_me: [],
    selection: ALL,
    pulses: { Calm: 'Low', Steady: 'Medium' },
    revision: '',
  };
  /** Every request that waits for its answer, the oldest first. A read is answered with what was there at its time. */
  open: {
    address: string;
    method: string;
    sent: unknown;
    answer: (status?: number, body?: unknown) => Promise<void>;
  }[] = [];

  constructor() {
    vi.spyOn(console, 'error').mockReturnValue();
    vi.stubGlobal('fetch', (address: string, { method = 'GET', body }: RequestInit = {}) => {
      const { saved } = this;
      return new Promise<Response>((resolve) => {
        const answer = async (status = 200, said?: unknown) => {
          this.open = this.open.filter((request) => request.answer !== answer);
          resolve(Response.json(address === '/api/player' ? saved : (said ?? null), { status }));
          await settle();
        };
        const sent: unknown = typeof body === 'string' ? JSON.parse(body) : undefined;
        this.open.push({ address, method, sent, answer });
      });
    });
  }

  has(changes: Partial<Library>) {
    this.saved = { ...this.saved, ...changes };
  }

  readonly waiting = () => this.open.map(({ address }) => address);

  /** Answers the oldest request to this address. */
  async answer(address: string, status?: number, body?: unknown) {
    const request = this.open.find((request) => request.address === address);
    if (!request) throw new Error(`${address} was not asked for`);
    await request.answer(status, body);
  }

  /** A player that has read the library. */
  async loaded() {
    const player = new Player();
    void player.load();
    await this.answer('/api/player');
    return player;
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve));
