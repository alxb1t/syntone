/** What the server says of presets, GPUs and the session: `src/syntone/server/make.py`. */

export interface Preset {
  name: string;
  prompt: string;
  category: string;
  mood: string;
  tempo: number;
  /** In seconds, as every length and duration here. */
  length: number;
}

/** What a prompt chooses its category and mood from. */
export interface Kinds {
  categories: string[];
  moods: string[];
}

export interface Offer {
  gpu: string;
  /** Dollars an hour. */
  price: number;
  in_stock: boolean;
  /** Dollars an hour that are billed beside the price. */
  beside: number;
  /** So many seconds of what the limit pays for are kept for a slow start and the stop. */
  kept: number;
}

export interface Offers {
  offers: Offer[];
  why_none: string | null;
}

export interface SessionStep {
  name: 'waiting' | 'starting' | 'loading' | 'making' | 'copying' | 'releasing';
  /** The number of the track that is made or copied. */
  track: number | null;
  /** On the session's clock. */
  started: number;
  ended: number | null;
}

export interface SessionTrack extends Omit<Preset, 'name'> {
  /** Its place in the batch, from 1. */
  number: number;
  preset: string | null;
  state: 'queued' | 'making' | 'copying' | 'measuring' | 'made' | 'failed' | 'not made';
  /** Its id in the library. */
  track: string | null;
  /** Its name, once it is in the library. */
  name: string | null;
  /** It is there, and was not judged yet. */
  is_new: boolean;
}

export interface Session {
  id: number;
  limit: number;
  highest_price: number;
  started_at: string;
  /** What the provider last confirmed. */
  state: 'waiting' | 'running' | 'unconfirmed' | 'released';
  /** In vain: no GPU was free, as a rule. */
  tries: number;
  /** While it waits: why the last try failed, when it was not for lack of stock. */
  why_none: string | null;
  /** One was asked for, and it was not said that none was rented. With no `gpu` it is not known whether one was. */
  maybe_rented: boolean;
  gpu: string | null;
  price: number | null;
  ending: 'done' | 'stopped' | 'limit' | 'failed' | 'quit' | 'given up' | null;
  why: string | null;
  released_at: string | null;
  /** The GPU is released, and each track that was copied is measured, or left for the next start to measure. */
  over: boolean;
  /** Once the GPU is released: why the end of the session could not be written at the last try, as a sentence. */
  why_not_over: string | null;
  /** Its summary was left. */
  seen: boolean;
  /** As of now, or of the release. */
  clock: number;
  cost: number;
  steps: SessionStep[];
  tracks: SessionTrack[];
}

/** What is known of the GPU, in whatever session it was rented. */
export interface Release {
  /** The provider was asked for it and has not confirmed it: a GPU may still cost money. */
  unconfirmed: boolean;
  /** The provider is being asked now. */
  asking: boolean;
  /** Why it was not confirmed the last time, as a sentence, when that is known. */
  why: string | null;
  /** The limit is spent, so the GPU should have stopped itself by now. Syntone goes on trying to delete it. */
  should_have_stopped: boolean;
}

export interface News {
  practice: boolean;
  /** The most that a session can be asked for: more is refused. */
  most: {
    /** Dollars, as a spend limit; and dollars an hour, as a highest price. */
    amount: number;
    /** In one batch. */
    tracks: number;
  };
  release: Release;
  /** The newest one, unless it was given up before anything was rented. */
  session: Session | null;
  /** So many tracks of the library were not judged yet, of whatever session. */
  new_tracks: number;
  /** That of the library: `Library` in `src/player/library.ts`. */
  revision: string;
}

export interface Batch {
  limit: number;
  highest_price: number;
  tracks: (Omit<Preset, 'name'> & { preset: string | null; count: number })[];
}

/** What the pretend GPU can play. */
export interface Practice {
  scenarios: { name: string; says: string }[];
  /** The name of the one it plays from the next session on. */
  chosen: string;
}

/** The server answered, and did not do it. The message says why, to the operator. */
export class Refused extends Error {
  constructor(
    why: string,
    readonly status: number,
    /** With trouble in the library there are no news, but this is known all the same. Null when it is not. */
    readonly release: Release | null = null,
  ) {
    super(why);
  }
}

/** The server does not know what it was asked about, or not any more. */
export const isNotThere = (wrong: unknown) => wrong instanceof Refused && wrong.status === 404;

/** Why a question to the server came to nothing, as a sentence. */
export const whyNot = (wrong: unknown) =>
  wrong instanceof Refused ? wrong.message : 'Syntone did not answer.';

export const NO_ANSWER = 'Syntone does not answer.';

/** The same of a question that is asked again and again, for as long as it comes to nothing. */
export const whyUnread = (wrong: unknown) => (wrong instanceof Refused ? wrong.message : NO_ANSWER);

/**
 * The one way to ask the server, or with a method to write. Gives its answer as it is, and throws `Refused` when it did
 * not do it. A `body` is sent as JSON, also `false` and an empty string.
 */
export async function request(
  address: string,
  method?: string,
  body?: unknown,
  options?: RequestInit,
): Promise<Response> {
  const answer = await fetch(address, {
    ...options,
    method,
    ...(body !== undefined && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
  if (answer.ok) return answer;
  const said = (await answer.json().catch(() => null)) as {
    detail?: unknown;
    release?: Release | null;
  } | null;
  const why = typeof said?.detail === 'string' ? said.detail : null;
  throw new Refused(
    why ?? `Syntone answered with the error ${String(answer.status)}.`,
    answer.status,
    said?.release,
  );
}

/** The same, of an address that answers with JSON. Gives what the server says, if it says anything. */
export async function ask(...asked: Parameters<typeof request>): Promise<unknown> {
  const answer = await request(...asked);
  return answer.status === 204 ? null : answer.json();
}

export const getNews = async () => (await ask('/api/session')) as News;
export const getPresets = async () => (await ask('/api/presets')) as Preset[];
export const getKinds = async () => (await ask('/api/kinds')) as Kinds;
export const getOffers = async () => (await ask('/api/offers')) as Offers;
export const getPractice = async () => (await ask('/api/practice')) as Practice;

/** Under a name that no other has. Gives all presets, as `removePreset` does. */
export const savePreset = async (preset: Preset) =>
  (await ask('/api/presets', 'POST', preset)) as Preset[];

export const removePreset = async (name: string) =>
  (await ask(`/api/presets?name=${encodeURIComponent(name)}`, 'DELETE')) as Preset[];

/**
 * The one call that rents. Two places make it: the confirmation, and the button of a session that waits for a GPU,
 * which rents a dearer one at once (`NoStock` in `make/Running.tsx`).
 */
export const startSession = async (batch: Batch) =>
  (await ask('/api/session', 'POST', batch)) as News;

/** Stop now, or give up waiting for a GPU. */
export const stopSession = async ({ id }: Session) =>
  (await ask(`/api/session/${String(id)}/stop`, 'POST')) as News;

/** Ask the provider now for a release that it has not confirmed, and not only when Syntone tries again by itself. */
export const releaseAgain = async () => (await ask('/api/release', 'POST')) as News;

export const choosePractice = async (chosen: string) =>
  (await ask('/api/practice', 'PUT', { chosen })) as Practice;

/** Its summary is not shown any more. */
export const leaveSummary = async ({ id }: Session) =>
  (await ask(`/api/session/${String(id)}/seen`, 'POST')) as News;
