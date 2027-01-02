/** How times, money and counts are written, in the pill, on Make and in Library. */

/** `6:14`, `1:02:09` */
export function clock(seconds: number): string {
  const whole = Math.floor(seconds);
  const hours = Math.floor(whole / 3600);
  const minutes = String(Math.floor(whole / 60) % 60);
  const rest = String(whole % 60).padStart(2, '0');
  return hours ? `${String(hours)}:${minutes.padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

/** Dollars, rounded up to the cent: a cost is never shown lower than it is. */
export function toCent(cost: number): number {
  return Math.ceil(cost * 100 - 1e-6) / 100;
}

/** `$0.04` */
export function dollars(cost: number): string {
  return `$${toCent(cost).toFixed(2)}`;
}

/** Of a session that may have rented a GPU, and does not know which. */
export const COST_NOT_KNOWN = 'cost not known';

/** `14:21`, of a time that the server gave; nothing when it gave none. */
export function timeOfDay(time: string | null): string {
  if (time === null) return '';
  return new Date(time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

/** Made once: to make one for each day takes most of the time of a large library. */
const days = (year?: 'numeric') =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year });
const thisYear = days();
const otherYears = days('numeric');

/** `18 Dec`, of a time that the server gave; with the year when it is not this one. */
export function day(time: string): string {
  const date = new Date(time);
  const isThisYear = date.getFullYear() === new Date().getFullYear();
  return (isThisYear ? thisYear : otherYears).format(date);
}

/** The button to all that are new. */
export const auditionOf = (newTracks: number) => `Audition ${tracks(newTracks)}`;

/** `1 track`, `3 tracks` */
export function tracks(count: number): string {
  return `${String(count)} ${count === 1 ? 'track' : 'tracks'}`;
}
