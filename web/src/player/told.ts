/** What the notice tells of the music: docs/design/spec.md, section 4.1, has the sentences and their order. */

import type { Track } from './library';
import type { PlayerState } from './player';

interface Told {
  /** Full sentences; empty while all is well. */
  text: string;
  /** Something in it stays until it was seen. */
  isForOK: boolean;
}

/** `trouble` is what is wrong with the server now, as a sentence. It is why the music stopped only when that was by it. */
export function toldOf(
  {
    library,
    isBroken,
    isByServer,
    isAudition,
    cannotPlay,
    isChoiceUnsaved,
    notSaved,
  }: Pick<
    PlayerState,
    | 'library'
    | 'isBroken'
    | 'isByServer'
    | 'isAudition'
    | 'cannotPlay'
    | 'isChoiceUnsaved'
    | 'notSaved'
  >,
  trouble: string | null = null,
): Told {
  const { tracks = [], not_for_me = [] } = library ?? {};
  const namesOf = (ids: ReadonlySet<string>, among: Pick<Track, 'id' | 'name'>[]) =>
    [...ids].flatMap((id) => among.find((track) => track.id === id)?.name ?? []);
  const silent = namesOf(cannotPlay, tracks);
  const unsaved = namesOf(notSaved, [...tracks, ...not_for_me]);
  // An audition tells this by itself, on its page.
  const why = (isByServer ? trouble : null) ?? 'None of these tracks can be played.';
  const stopped = isBroken && !isAudition && why;
  const untilOK = [
    !isBroken && silent.length > 0 && `${withOthers(silent)} cannot be played.`,
    isChoiceUnsaved && 'The last choice was not saved.',
    unsaved.length > 0 &&
      `${withOthers(unsaved)} ${unsaved.length > 1 ? 'were' : 'was'} not saved.`,
  ];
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
