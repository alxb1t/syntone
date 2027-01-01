/** What the tests of the audition share. */

import type { Page } from '@playwright/test';

import type { AuditionNews } from '../src/audition/api';
import type { AuditionTrack, Verdict } from '../src/audition/rule';

export const cards = (page: Page) =>
  page.getByRole('group', { name: 'Tracks' }).getByRole('button');
export const card = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Tracks' }).getByRole('button', { name });
/** The current track, with the buttons of its verdicts. */
export const panel = (page: Page) => page.getByRole('region', { name: 'Now auditioning' });

/** What the page tells of a failure. The player has its own words for that: `notice` in music.ts. */
export const said = (page: Page) => page.getByRole('main').getByRole('alert');

/** What the server has to judge, and beside it these tracks. */
export async function toJudge(page: Page, shown: string[] = []): Promise<AuditionTrack[]> {
  const asked = new URLSearchParams(shown.map((id) => ['shown', id])).toString();
  const answer = await page.request.get(`/api/audition?${asked}`);
  return ((await answer.json()) as AuditionNews).tracks;
}

/** Saves a verdict on the server, as another page would. */
export const judge = (page: Page, id: string, verdict: Verdict) =>
  page.request.put(`/api/tracks/${id}/verdict`, {
    data: JSON.stringify(verdict),
    headers: { 'Content-Type': 'application/json' },
  });

/**
 * Answers in the place of the server: these are the tracks to judge, and what the newest session made. Each verdict is
 * kept, and then `onVerdict` gets them all.
 */
export async function answerAudition(
  page: Page,
  tracks: AuditionTrack[],
  session: AuditionNews['session'] = null,
  onVerdict: (verdicts: ReadonlyMap<string, Verdict>) => void = () => undefined,
) {
  const verdicts = new Map(tracks.map(({ id, verdict }) => [id, verdict]));
  await page.route(/\/api\/audition/, (route) => {
    const now = tracks.map((track) => ({ ...track, verdict: verdicts.get(track.id) }));
    return route.fulfill({ json: { tracks: now, session } });
  });
  await page.route('/api/tracks/*/verdict', (route) => {
    const id = decodeURIComponent(route.request().url().split('/').at(-2) ?? '');
    const said = route.request().postDataJSON() as Verdict | { verdict: Verdict };
    const verdict = typeof said === 'string' ? said : said.verdict; // nobody else judges here
    verdicts.set(id, verdict);
    onVerdict(verdicts);
    return route.fulfill({ json: verdict });
  });
}
