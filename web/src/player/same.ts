/**
 * For an answer that is read again and again: what it says anew is taken, and all else stays the very thing that was there
 * before. So whoever shows a part of it, or reckons with it, sees at a glance that there is nothing to do.
 */

/** Two of one kind, which hold no other things. */
const isSame = (a: object, b: object) => {
  const [was, now] = [Object.entries(a), Object.entries(b)];
  return was.length === now.length && was.every(([key, value]) => value === b[key as keyof object]);
};

/** `now`, or `before` when that is the same. */
export const asBefore = <T extends object>(before: T, now: T): T =>
  isSame(before, now) ? before : now;

/** The same of a list, and of each thing in it, wherever in the list that was before. */
export function listAsBefore<T extends object>(
  before: T[],
  now: T[],
  idOf: (one: T) => string,
): T[] {
  const known = new Map(before.map((one) => [idOf(one), one]));
  const list = now.map((one) => asBefore(known.get(idOf(one)) ?? one, one));
  return asBefore(before, list);
}

/** The marks with this one among them, as the last one, or without it. */
export const marked = (marks: ReadonlySet<string>, id: string, isSo: boolean) =>
  marks.has(id) === isSo
    ? marks
    : new Set(isSo ? [...marks, id] : [...marks].filter((other) => other !== id));
