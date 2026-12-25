/**
 * What this browser keeps for itself, over a reload. It may keep nothing, or something that another version wrote:
 * the app does without then.
 */

const nameOf = (what: string) => `syntone.${what}`;

export function keep(what: string, value: unknown) {
  try {
    localStorage.setItem(nameOf(what), JSON.stringify(value));
  } catch {
    // It holds until the page is closed.
  }
}

/** Undefined when it is not there, or not what `isRight` asks for. */
export function kept<T>(what: string, isRight: (value: unknown) => value is T): T | undefined {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(nameOf(what)) ?? 'null');
    return isRight(value) ? value : undefined;
  } catch {
    return undefined;
  }
}
