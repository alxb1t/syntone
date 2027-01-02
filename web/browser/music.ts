import { expect, type Page, type Route } from '@playwright/test';

import type { PulseStrength } from '../src/parts';
import type { Library } from '../src/player/library';
import type { Selection } from '../src/player/selection';
import type { News } from '../src/session/api';

/**
 * A track made for a test: one steady level on the left and on the right, so that what comes out is the gain, and
 * says which track it is.
 */
export interface Tone {
  name: string;
  preset?: string;
  level: [left: number, right: number];
  /** Another level from a place on, in seconds: it tells where in the track the sound is. */
  later?: { from: number; level: [left: number, right: number] };
  /** In seconds. */
  length: number;
  loudness?: number | null;
  liked?: boolean;
  /** False: it is NEW. */
  heard?: boolean;
  category?: string;
  mood?: string;
  tempo?: number | null;
  /** A time in ISO form. */
  made_at?: string;
  /** It is not for me since then. A time in ISO form. */
  removed_at?: string;
}

/**
 * The one of the server's own library. Whatever a test says in the place of the library, or of the news, has it too: at
 * another one the page would read the library again, at a moment that no test has chosen.
 */
export async function revisionOf(page: Page): Promise<string> {
  return ((await (await page.request.get('/api/player')).json()) as Library).revision;
}

/**
 * Gives the app these tracks and no others, without a pulse. What is said of them is kept, and how strong a mood pulses,
 * for the page reads them again after that. The selection is not.
 */
export async function give(
  page: Page,
  tones: Tone[],
  selection: Partial<Selection> = {},
  otherRevision?: string,
) {
  const revision = otherRevision ?? (await revisionOf(page));
  /** What was said of each, by its id, which is the name that it has in `tones`. */
  const said = new Map<string, Partial<Tone>>();
  const deleted = new Set<string>();
  const pulses: Library['pulses'] = { Calm: 'Off', Steady: 'Off', Driving: 'Off' };
  const now = () =>
    tones
      .filter(({ name }) => !deleted.has(name))
      .map((tone) => ({ id: tone.name, ...tone, ...said.get(tone.name) }));
  await page.route('/api/player', (route) =>
    route.fulfill({
      json: {
        revision,
        categories: [
          { name: 'Electronic', hue: 200 },
          { name: 'Classical', hue: 25 },
          { name: 'Cinematic', hue: 285 },
        ],
        moods: ['Calm', 'Steady', 'Driving'],
        tracks: now()
          .filter(({ removed_at }) => !removed_at)
          .map(
            ({
              id,
              name,
              preset = null,
              length,
              loudness = null,
              liked = false,
              heard = true,
              category = 'Electronic',
              mood = 'Calm',
              tempo = 72,
              made_at = '2026-12-18T12:00:00Z',
            }) => ({
              id,
              name,
              preset,
              category,
              mood,
              tempo,
              length,
              loudness,
              made_at,
              liked,
              heard,
            }),
          ),
        not_for_me: now()
          .filter(({ removed_at }) => removed_at)
          .map(({ id, name, category = 'Electronic', mood = 'Calm', removed_at = '' }) => ({
            id,
            name,
            category,
            mood,
            removed_at,
          }))
          .sort((a, b) => b.removed_at.localeCompare(a.removed_at)),
        selection: { favourites: false, category: null, mood: null, ...selection },
        pulses,
      },
    }),
  );
  await page.route('/api/player/selection', (route) => route.fulfill({ status: 204 }));
  await page.route('/api/moods/*/pulse', (route) => {
    const mood = new URL(route.request().url()).pathname.split('/')[3] ?? '';
    pulses[mood] = route.request().postDataJSON() as PulseStrength;
    return route.fulfill({ status: 204 });
  });
  /** The id in `/api/tracks/<id>`, or in an address under it. */
  const idIn = (route: Route) =>
    decodeURIComponent(new URL(route.request().url()).pathname.split('/')[3] ?? '');
  const keep = (route: Route, changes: Partial<Tone>) => {
    said.set(idIn(route), { ...said.get(idIn(route)), ...changes });
  };
  await page.route('/api/tracks/*/liked', (route) => {
    const liked = route.request().postDataJSON() as boolean;
    keep(route, liked ? { liked, heard: true } : { liked });
    return route.fulfill({ status: 204 });
  });
  for (const what of ['category', 'mood']) {
    await page.route(`/api/tracks/*/${what}`, (route) => {
      keep(route, { [what]: route.request().postDataJSON() as string });
      return route.fulfill({ status: 204 });
    });
  }
  await page.route('/api/tracks/*/not-for-me', (route) => {
    const isBack = route.request().method() === 'DELETE';
    keep(route, { removed_at: isBack ? undefined : new Date().toISOString() });
    return route.fulfill({ status: 204 });
  });
  await page.route('/api/tracks/*', (route) => {
    deleted.add(idIn(route));
    return route.fulfill({ status: 204 });
  });
  await page.route('/api/tracks/*/name', (route) => {
    const name = (route.request().postDataJSON() as string).trim() || GIVEN_NAME;
    keep(route, { name });
    return route.fulfill({ json: name });
  });
  await page.route('/api/tracks/*/beats', (route) => route.fulfill({ json: [] }));
  for (const tone of tones) {
    await page.route(audioOf(tone), (route) =>
      route.fulfill({ contentType: 'audio/wav', body: wav(tone) }),
    );
  }
}

/** Somebody else has made these the tracks of the library, and the page is seen again: the news tell it, and it reads them. */
export async function changeTo(page: Page, tones: Tone[]) {
  const revision = `with ${tones.map((tone) => JSON.stringify(tone)).join()}`;
  await give(page, tones, {}, revision);
  await page.route('/api/session', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...((await response.json()) as News), revision } });
  });
  const answer = page.waitForResponse('/api/player');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await answer;
}

/** What a track is called again when its own name is taken away. */
export const GIVEN_NAME = 'Given Name';

export const audioOf = ({ name }: Tone) => `/api/tracks/${name}/audio`;

/** Gives the app its own library, but for these parts of it. */
export async function alter(page: Page, changes: Partial<Library>) {
  await page.route('/api/player', async (route) => {
    const response = await route.fetch();
    const library = (await response.json()) as Library;
    await route.fulfill({ response, json: { ...library, ...changes } });
  });
}

/** The chance in the page: it always takes the first track of those left, in the order they were given. */
export async function noChance(page: Page) {
  await page.addInitScript(() => {
    Math.random = () => 0;
  });
}

/** The sound of a track, as its file would be. */
export function wav({ level, later, length }: Tone): Buffer {
  const rate = 8000;
  const frames = Math.round(length * rate);
  const file = Buffer.alloc(44 + frames * 4);
  file.write('RIFF', 0);
  file.writeUInt32LE(36 + frames * 4, 4);
  file.write('WAVEfmt ', 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20); // whole numbers
  file.writeUInt16LE(2, 22); // channels
  file.writeUInt32LE(rate, 24);
  file.writeUInt32LE(rate * 4, 28);
  file.writeUInt16LE(4, 32);
  file.writeUInt16LE(16, 34); // bits
  file.write('data', 36);
  file.writeUInt32LE(frames * 4, 40);
  for (let i = 0; i < frames; i++) {
    const [left, right] = later && i >= later.from * rate ? later.level : level;
    file.writeInt16LE(Math.round(left * 32_767), 44 + i * 4);
    file.writeInt16LE(Math.round(right * 32_767), 46 + i * 4);
  }
  return file;
}

/** 128 samples of what came out: about 3 ms. */
interface Block {
  /** Of the audio context, in seconds. */
  time: number;
  /** So much time has passed just before it in which the browser has drawn nothing, in seconds. */
  gap: number;
  /** The loudest sample of each channel. */
  left: number;
  right: number;
  /** The softest sample of the left channel. */
  leftLow: number;
  /** The largest step from one sample to the next. A click is a large one. */
  step: number;
}

/**
 * So long after a hold comes what the app has done meanwhile, in seconds. As the sound goes on, its time may run for a
 * moment before the browser draws the first block, 50 ms were seen on a busy machine. An ease for that moment begins
 * late, and what ends with it is cut.
 */
const AFTER_HOLD = 0.2;

/** Keeps a record of all that the app plays from here on, without a hole, however slow the page is. */
export async function record(page: Page) {
  await page.addInitScript((AFTER_HOLD) => {
    const recorder = `registerProcessor('recorder', class extends AudioWorkletProcessor {
      last = [0, 0];
      blocks = [];
      following = 0;
      process([input]) {
        // The browser's count may stand still for some blocks, as in \`modulator.ts\`, though the sound goes on.
        const from = Math.max(currentFrame, this.following);
        const gap = (from - this.following) / sampleRate;
        this.following = from + 128;
        const block = { time: from / sampleRate, gap, left: 0, right: 0, leftLow: Infinity, step: 0 };
        ['left', 'right'].forEach((side, channel) => {
          for (const sample of input[channel] ?? input[0] ?? [0]) {
            block[side] = Math.max(block[side], Math.abs(sample));
            if (side === 'left') block.leftLow = Math.min(block.leftLow, Math.abs(sample));
            block.step = Math.max(block.step, Math.abs(sample - this.last[channel]));
            this.last[channel] = sample;
          }
        });
        this.blocks.push(block);
        if (this.blocks.length === 8) this.port.postMessage(this.blocks.splice(0));
        return true;
      }
    })`;
    const blocks: unknown[] = [];
    class RecordedContext extends AudioContext {
      private readonly out: GainNode;
      /** From the moment that `holdSound` has named until it goes on. */
      isHeld = false;
      /** The time at which comes what the app has done while it was held. */
      private comesAt = 0;
      constructor(options?: AudioContextOptions) {
        // Not at the rate of this machine's loudspeakers: headphones that are used as a headset have 16 kHz, and a
        // block is 8 ms then.
        super({ ...options, sampleRate: 44_100 });
        // The first of all listeners: the app does not hear of it.
        this.addEventListener('statechange', (event) => {
          if (this.isHeld) event.stopImmediatePropagation();
        });
        this.out = new GainNode(this);
        this.out.connect(super.destination);
        Object.assign(window, { recorded: { context: this, blocks } });
        const module = URL.createObjectURL(new Blob([recorder], { type: 'text/javascript' }));
        void this.audioWorklet.addModule(module).then(() => {
          const node = new AudioWorkletNode(this, 'recorder', { numberOfOutputs: 0 });
          node.port.onmessage = ({ data }) => {
            const last = data as Block[];
            for (const block of last) {
              // A fade goes on in the gap after a hold, and none here is steeper than 1 in a second. What is more is a cut.
              if (block.time < this.comesAt) block.step = Math.max(0, block.step - block.gap);
            }
            blocks.push(...last);
            const { holdAt } = window as Recorded;
            const isThere = ({ left, right }: Block) =>
              `${left.toFixed(2)} ${right.toFixed(2)}` === holdAt;
            if (this.isHeld || !last.some(isThere)) return;
            this.isHeld = true;
            void this.suspend().then(() => {
              this.comesAt = super.currentTime + AFTER_HOLD;
              delete (window as Recorded).holdAt;
            });
          };
          this.out.connect(node);
        });
      }
      override get state() {
        return this.isHeld ? 'running' : super.state;
      }
      /** What the app reads. It stands still from the hold on, until the sound has come to where that is done. */
      override get currentTime() {
        return Math.max(super.currentTime, this.comesAt);
      }
      /** A Play while it is held plays only once it goes on. */
      override resume() {
        return this.isHeld ? Promise.resolve() : super.resume();
      }
      override get destination(): AudioDestinationNode {
        return this.out as unknown as AudioDestinationNode;
      }
    }
    Object.assign(window, { AudioContext: RecordedContext });
  }, AFTER_HOLD);
}

type Recorded = Window & {
  recorded?: { context: AudioContext & { isHeld: boolean }; blocks: Block[] };
  /** What is to be heard when the sound is held, as `holdSound` says it. Gone once it stands still. */
  holdAt?: string;
};

/** The whole record so far. */
export const blocksOf = (page: Page) =>
  page.evaluate(() => (window as unknown as Recorded).recorded?.blocks ?? []);

/** How long a test waits for the music, in milliseconds: on a busy machine it comes late. */
const LONG = 30_000;

/** What comes out now, left and right. */
export const levelOf = (page: Page) => async () => {
  const [left = 0, right = 0] = await page.evaluate(() => {
    const last = (window as unknown as Recorded).recorded?.blocks.at(-1);
    return last ? [last.left, last.right] : [];
  });
  return [Number(left.toFixed(2)), Number(right.toFixed(2))];
};

/** Waits until this is what comes out. */
export const hears = (page: Page, ...level: [left: number, right: number]) =>
  expect.poll(levelOf(page), { intervals: [50], timeout: LONG }).toEqual(level);

/** Waits until the sound has come this far, in seconds of the audio context. */
export const comesTo = (page: Page, time: number) =>
  expect
    .poll(async () => (await blocksOf(page)).at(-1)?.time, { timeout: LONG })
    .toBeGreaterThan(time);

/**
 * The next time that this is what comes out, the time of the sound stands still, until it `goesOn`. The app is not told:
 * what is pressed meanwhile comes just after that moment of the music, `AFTER_HOLD`, however long the machine takes for it.
 */
export async function holdSound(page: Page, ...level: [left: number, right: number]) {
  const at = level.map((one) => one.toFixed(2)).join(' ');
  await page.evaluate((at) => {
    (window as Recorded).holdAt = at;
  }, at);
  return {
    isHeld: () =>
      expect
        .poll(() => page.evaluate(() => (window as Recorded).holdAt), { timeout: LONG })
        .toBeUndefined(),
    goesOn: () =>
      page.evaluate(async () => {
        const { context } = (window as Recorded).recorded ?? {};
        if (!context) return;
        context.isHeld = false;
        await context.resume();
      }),
  };
}

/** The lowest and the highest level on the left in the last third of a second: some pulses. */
export const swingOf = (page: Page) => async () => {
  const blocks = (await blocksOf(page)).slice(-128);
  return [
    Math.min(...blocks.map(({ leftLow }) => leftLow)).toFixed(2),
    Math.max(...blocks.map(({ left }) => left)).toFixed(2),
  ];
};

/** Whether the time of the sound goes on. */
export const stateOf = (page: Page) => () =>
  page.evaluate(() => (window as unknown as Recorded).recorded?.context.state);

/** The time of the audio context now, in seconds. It stands still in a pause. */
export const clockOf = (page: Page) =>
  page.evaluate(() => (window as unknown as Recorded).recorded?.context.currentTime ?? 0);

/** What the browser does to the sound by itself, and not the app. Says at which time of the audio context. */
export const fromOutside = (page: Page, what: 'suspend' | 'resume') =>
  page.evaluate(async (what) => {
    const { context } = (window as unknown as Recorded).recorded ?? {};
    await context?.[what]();
    return context?.currentTime ?? NaN;
  }, what);

/** The longest time without a sound between the first and the last one, in seconds. */
export function longestSilence(blocks: Block[]) {
  const heard = blocks.filter(({ left, right }) => Math.max(left, right) > 0.01);
  return Math.max(...heard.map(({ time }, i) => time - (heard[i - 1]?.time ?? time)));
}

/** How long the left one is still heard once the right one is, in seconds. */
export function fadeOf(blocks: Block[]) {
  const from = blocks.find(({ right }) => right > 0)?.time ?? NaN;
  const to = blocks.findLast(({ left }) => left > 0.001)?.time ?? NaN;
  return to - from;
}

export const largestStep = (blocks: Block[]) => Math.max(...blocks.map(({ step }) => step));

/**
 * The app has its own chain, but Chrome renders it at once, and not to the sound card. Nothing sounds before
 * `rendered` asks for it.
 */
export async function playOffline(page: Page, length: { sampleRate: number; seconds: number }) {
  await page.addInitScript(({ sampleRate, seconds }) => {
    class Rendered extends OfflineAudioContext {
      constructor() {
        super({ numberOfChannels: 2, length: seconds * sampleRate, sampleRate });
      }
      // The app pauses and goes on with these.
      override resume = () => Promise.resolve();
      override suspend = () => Promise.resolve();
    }
    const starts: Start[] = [];
    const start = Reflect.get(AudioBufferSourceNode.prototype, 'start');
    AudioBufferSourceNode.prototype.start = function (when = 0, from = 0) {
      start.call(this, when, from);
      starts.push({ when, source: this });
    };
    Object.assign(window, { AudioContext: Rendered, starts });
  }, length);
}

interface Start {
  when: number;
  source: AudioBufferSourceNode;
}

/** What comes out once so many tracks are set to start, and when they do. `only` leaves out all but one of them. */
export async function rendered(page: Page, { starts, only }: { starts: number; only?: number }) {
  type Page = Window & { starts?: Start[] };
  await page.waitForFunction((n) => ((window as Page).starts?.length ?? 0) >= n, starts);
  const { whens, channels } = await page.evaluate(async (only) => {
    const starts = [...((window as Page).starts ?? [])];
    const [first] = starts;
    if (!first) throw new Error('nothing starts');
    starts.forEach(({ source }, i) => {
      if (only !== undefined && i !== only) source.disconnect();
    });
    if (only !== undefined) {
      // While this is rendered, the app sets the ones after them to start. They are heard only if it is quick enough.
      const start = Reflect.get(AudioBufferSourceNode.prototype, 'start');
      AudioBufferSourceNode.prototype.start = function (when, from) {
        this.disconnect();
        start.call(this, when, from);
      };
    }
    const audio = await (first.source.context as OfflineAudioContext).startRendering();
    const base64 = (samples: Float32Array<ArrayBuffer>) =>
      new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => {
          const url = reader.result as string;
          resolve(url.slice(url.indexOf(',') + 1));
        };
        reader.readAsDataURL(new Blob([samples]));
      });
    return {
      whens: starts.map(({ when }) => when),
      channels: await Promise.all([0, 1].map((i) => base64(audio.getChannelData(i)))),
    };
  }, only);
  const [left, right] = channels.map(
    (text) => new Float32Array(Uint8Array.from(Buffer.from(text, 'base64')).buffer),
  ) as [Float32Array, Float32Array];
  return { starts: whens, left, right };
}

/** The steepest fade there is, at the levels below, is well under this. A cut is far above it. */
export const CLICK = 0.01;

export const LEFT: Tone = { name: 'left', level: [0.5, 0], length: 60 };
export const RIGHT: Tone = { name: 'right', level: [0, 0.5], length: 60 };
export const BOTH: Tone = { name: 'both', level: [0.3, 0.3], length: 60 };

export const press = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).click();
/** Its name on Listen. */
export const track = (page: Page) => page.getByRole('heading', { level: 1 });

/** The selection control on Listen. */
export const control = (page: Page) =>
  page.getByRole('main', { name: 'Listen' }).locator('button[aria-expanded]');
/** The player under Library and Make. */
export const bar = (page: Page) => page.getByRole('contentinfo', { name: 'Player' });

/** What went wrong with the music, on every place. It is always there, and empty while all is well. */
export const notice = (page: Page) => page.locator('[data-told]').getByRole('alert');

/** What takes the notice away. */
export const ok = (page: Page) => page.getByRole('button', { name: 'OK', exact: true });

/** Listen, with these tracks in this order. */
export async function open(page: Page, tones: Tone[], selection?: Partial<Selection>) {
  await noChance(page);
  await record(page);
  await give(page, tones, selection);
  await page.goto('/listen');
  await expect(track(page)).toHaveText(tones[0]?.name ?? '');
}

/** What waits for `free` waits until it is let go. */
export function gate() {
  let letGo = () => {}; // eslint-disable-line @typescript-eslint/no-empty-function
  const free = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  return { free, letGo };
}

/** Holds the audio of a track back, once it was asked for, until it is let go. */
export async function hold(page: Page, tone: Tone) {
  const { free, letGo } = gate();
  await page.route(audioOf(tone), async (route) => {
    await free;
    await route.fallback().catch(() => undefined); // the app may have called it off
  });
  return { asked: page.waitForRequest(audioOf(tone)), letGo };
}
