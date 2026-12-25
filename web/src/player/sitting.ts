/** The session clock: how long sound has played in this sitting. The browser keeps it. */
export interface Sitting {
  /** In seconds. */
  played: number;
  /** When it was heard last, in milliseconds since 1970: the page may be closed meanwhile. */
  last: number;
}

/** So long without a sound ends a sitting. */
const BREAK = 30 * 60_000;

/** The sitting at the time `now`, after `more` seconds of sound that end now. It may be another one. */
export function goOn(sitting: Sitting, now: number, more = 0): Sitting {
  const { played, last } = sitting;
  if (now - more * 1000 - last >= BREAK) return { played: more, last: now };
  return more > 0 ? { played: played + more, last: now } : sitting;
}

/** `1:24:07` */
export function clockFace(seconds: number): string {
  const two = (value: number) => String(Math.floor(value) % 60).padStart(2, '0');
  return `${String(Math.floor(seconds / 3600))}:${two(seconds / 60)}:${two(seconds)}`;
}
