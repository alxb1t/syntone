/** What the notice tells of the music: docs/design/spec.md, section 4.1, has the sentences and their order. */

import type { PlayerState } from './player';

interface Told {
  /** Full sentences; empty while all is well. */
  text: string;
  /** Something in it stays until it was seen. */
  isForOK: boolean;
}

/** `atFault` is a sentence of why the server, and no track, is at fault. */
export function toldOf(
  {
    library,
    isBroken,
    isAudition,
    cannotPlay,
  }: Pick<PlayerState, 'library' | 'isBroken' | 'isAudition' | 'cannotPlay'>,
  atFault?: string,
): Told {
  const nameOf = (id: string) => library?.tracks.find((track) => track.id === id)?.name ?? [];
  const names = [...cannotPlay].flatMap(nameOf);
  // An audition tells this by itself, on its page.
  const stopped = isBroken && !isAudition && (atFault ?? 'None of these tracks can be played.');
  const untilOK = [!isBroken && names.length > 0 && `${withOthers(names)} cannot be played.`];
  return {
    text: [stopped, ...untilOK].filter(Boolean).join(' '),
    isForOK: untilOK.some(Boolean),
  };
}

/** Several tracks by the name of the first. */
function withOthers([first = '', ...others]: string[]): string {
  if (others.length === 0) return first;
  return others.length === 1
    ? `${first} and another track`
    : `${first} and ${String(others.length)} other tracks`;
}
