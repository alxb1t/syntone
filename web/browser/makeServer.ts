import type { Page } from '@playwright/test';

import type { Kinds, News, Offers, Preset } from '../src/session/api';
import { revisionOf } from './music';

const preset = (
  name: string,
  category: string,
  mood: string,
  tempo: number,
  prompt: string,
): Preset => ({ name, category, mood, tempo, length: 300, prompt });

/** The sample data of frames 09 to 13. */
const PRESETS = [
  preset(
    'Lantern hours',
    'Cinematic',
    'Calm',
    72,
    'Slow cinematic ambient. Warm low strings, a felt piano far back in the room, long reverb tails. No percussion, no melody that resolves, no sudden changes in level. Instrumental.',
  ),
  preset('Glass grid', 'Electronic', 'Steady', 96, 'Minimal electronic. Soft analog arpeggio.'),
  preset(
    'Study in D',
    'Classical',
    'Calm',
    60,
    'Solo piano with a quiet string quartet. Slow, even phrases in D major. Nothing louder than mezzo-piano, no rubato, no cadences that ask to be noticed. Instrumental.',
  ),
  preset(
    'Night freight',
    'Electronic',
    'Driving',
    124,
    'Driving electronic. Dry four-on-the-floor kick, rolling bass line, short muted synth stabs. Constant energy from the first bar to the last. No breakdowns, no risers, no vocals.',
  ),
];

export function drawnPreset(name: string): Preset {
  const preset = PRESETS.find((one) => one.name === name);
  if (!preset) throw new Error(`no frame has the preset ${name}`);
  return preset;
}

/** What Glass grid is edited to in the frames. */
export const EDITED =
  'Minimal electronic. Soft analog arpeggio, round sub bass, steady closed hi-hat. Slightly brighter than usual, with a slow filter sweep every sixteen bars. No drops, no build-ups, no vocals.';

export const NEWS: News = {
  practice: false,
  most: { amount: 5, tracks: 45 },
  release: { unconfirmed: false, asking: false, why: null, should_have_stopped: false },
  session: null,
  new_tracks: 0,
  revision: '',
};
const KINDS: Kinds = {
  categories: ['Electronic', 'Classical', 'Cinematic'],
  moods: ['Calm', 'Steady', 'Driving'],
};

/** All that Make asks for. An answer to `start` is a status and what goes with it. */
interface Said extends Offers {
  presets: Preset[];
  news: News;
  start: { status: number; json: unknown };
}

/**
 * Answers what Make asks of the server, with the sample data of the frames but for the changes. What is `said` can be
 * changed later on, and `started` has each batch that was to be rented for.
 */
export async function answerMake(page: Page, changes: Partial<Said> = {}) {
  const said: Said = {
    offers: [{ gpu: 'RTX A4000 · 16 GB', price: 0.19, in_stock: true, beside: 0, kept: 0 }],
    why_none: null,
    presets: PRESETS,
    news: NEWS,
    start: { status: 409, json: { detail: 'Nothing is rented in this test.' } },
    ...changes,
  };
  const started: unknown[] = [];
  const revision = await revisionOf(page);
  await page.route('/api/presets', (route) => route.fulfill({ json: said.presets }));
  await page.route('/api/kinds', (route) => route.fulfill({ json: KINDS }));
  await page.route('/api/offers', (route) =>
    route.fulfill({ json: { offers: said.offers, why_none: said.why_none } }),
  );
  await page.route('/api/session', (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ json: { ...said.news, revision } });
    }
    started.push(route.request().postDataJSON());
    return route.fulfill(said.start);
  });
  return { said, started };
}

/** Chooses the batch of frames 09 and 10: 2 of Lantern hours, 3 of Glass grid, edited, and 1 of Study in D. */
export async function chooseAsDrawn(page: Page) {
  for (const [name, more] of [
    ['Lantern hours', 1],
    ['Glass grid', 2],
    ['Study in D', 0],
  ] as const) {
    await page.getByRole('checkbox', { name }).check();
    const card = page.getByRole('article', { name });
    for (let time = 0; time < more; time++) {
      await card.getByRole('button', { name: 'One more' }).click();
    }
  }
  await page
    .getByRole('article', { name: 'Glass grid' })
    .getByRole('button', { name: 'Edit for this run' })
    .click();
  await page.getByLabel('Prompt for Glass grid, this run only').fill(EDITED);
}
