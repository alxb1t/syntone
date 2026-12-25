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
}

export interface Session {
  id: number;
  limit: number;
  highest_price: number;
  started_at: string;
  /** What the provider last confirmed. */
  state: 'waiting' | 'running' | 'unconfirmed' | 'released';
  /** How often no GPU was free. */
  tries: number;
  gpu: string | null;
  price: number | null;
  ending: 'done' | 'stopped' | 'limit' | 'failed' | 'quit' | 'given up' | null;
  why: string | null;
  released_at: string | null;
  /** The GPU is released, and each track that was copied is measured. */
  over: boolean;
  /** As of now, or of the release. */
  clock: number;
  cost: number;
  steps: SessionStep[];
  tracks: SessionTrack[];
}

export interface News {
  practice: boolean;
  /** Of the GPU, in whatever session it was rented. */
  release: {
    /** The provider was asked for it and has not confirmed it: a GPU may still cost money. */
    unconfirmed: boolean;
    /** The provider is being asked now. */
    asking: boolean;
  };
  /** The newest one, until its summary was left. */
  session: Session | null;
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
class Refused extends Error {}

/** Why a question to the server came to nothing, as a sentence. */
export const whyNot = (wrong: unknown) =>
  wrong instanceof Refused ? wrong.message : 'Syntone did not answer.';

async function ask(address: string, options?: RequestInit): Promise<Response> {
  const answer = await fetch(address, options);
  if (answer.ok) return answer;
  const said = (await answer.json().catch(() => null)) as { detail?: unknown } | null;
  const why = typeof said?.detail === 'string' ? said.detail : null;
  throw new Refused(why ?? `Syntone answered with the error ${String(answer.status)}.`);
}

export async function getNews(): Promise<News> {
  return (await (await ask('/api/session')).json()) as News;
}

export async function getPresets(): Promise<Preset[]> {
  return (await (await ask('/api/presets')).json()) as Preset[];
}

/** Under a name that no other has. Gives all presets, as `removePreset` does. */
export async function savePreset(preset: Preset): Promise<Preset[]> {
  const answer = await ask('/api/presets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(preset),
  });
  return (await answer.json()) as Preset[];
}

export async function removePreset(name: string): Promise<Preset[]> {
  const address = `/api/presets?name=${encodeURIComponent(name)}`;
  return (await (await ask(address, { method: 'DELETE' })).json()) as Preset[];
}

export async function getKinds(): Promise<Kinds> {
  return (await (await ask('/api/kinds')).json()) as Kinds;
}

export async function getOffers(): Promise<Offers> {
  return (await (await ask('/api/offers')).json()) as Offers;
}

/** The one call that rents. Only the confirmation makes it. */
export async function startSession(batch: Batch): Promise<News> {
  const answer = await ask('/api/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(batch),
  });
  return (await answer.json()) as News;
}

/** Stop now, or give up waiting for a GPU. */
export async function stopSession(session: Session): Promise<News> {
  const answer = await ask(`/api/session/${String(session.id)}/stop`, { method: 'POST' });
  return (await answer.json()) as News;
}

/** Ask the provider once more for a release that it has not confirmed. */
export async function releaseAgain(): Promise<News> {
  return (await (await ask('/api/release', { method: 'POST' })).json()) as News;
}

export async function getPractice(): Promise<Practice> {
  return (await (await ask('/api/practice')).json()) as Practice;
}

export async function choosePractice(chosen: string): Promise<Practice> {
  const answer = await ask('/api/practice', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chosen }),
  });
  return (await answer.json()) as Practice;
}

export async function leaveSummary(session: Session): Promise<void> {
  await ask(`/api/session/${String(session.id)}/seen`, { method: 'POST' });
}
