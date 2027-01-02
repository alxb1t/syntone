/** The session clock: how long sound has played in this sitting. The browser keeps it. */
export interface Sitting {
  /** In seconds. */
  played: number;
  /** When it was heard last, in milliseconds since 1970: the page may be closed meanwhile. */
  last: number;
}

/** So long without a sound ends a sitting. */
const BREAK = 30 * 60_000;

/** Whether another sitting starts at the time `now`, after `more` seconds of sound that end now. */
export const isOver = ({ last }: Sitting, now: number, more = 0) =>
  now - more * 1000 - last >= BREAK;

/** How long it is from `now` until that is so without another sound, in milliseconds. */
export const endsIn = ({ last }: Sitting, now: number) => last + BREAK - now;

/** The sitting at the time `now`, after `more` seconds of sound that end now. It may be another one. */
export function goOn(sitting: Sitting, now: number, more = 0): Sitting {
  if (isOver(sitting, now, more)) return { played: more, last: now };
  return more > 0 ? { played: sitting.played + more, last: now } : sitting;
}

/** `1:24:07` */
export function clockFace(seconds: number): string {
  const two = (value: number) => String(Math.floor(value) % 60).padStart(2, '0');
  return `${String(Math.floor(seconds / 3600))}:${two(seconds / 60)}:${two(seconds)}`;
}
