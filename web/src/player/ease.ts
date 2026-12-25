/** The gain follows with this time constant, in seconds: quick, and still without a click. */
const EASE = 0.01;
/** After so many time constants it is silent, or as good as. */
const QUIET = 6;

/** The time a gain takes to become silent when it eases to 0, in seconds. */
export const SILENT_IN = QUIET * EASE;

/**
 * Brings the gain there from where it is now, also when it is still on its way to somewhere else, within `seconds`.
 * This is how a change begins now: the audio thread is a little ahead of the time that the page reads, and an ease that
 * comes late begins late. A curve that comes late begins in its middle, which clicks, so a curve is only for a time
 * still to come.
 */
export function ease({ gain, context }: GainNode, to: number, seconds = SILENT_IN) {
  gain.setTargetAtTime(to, context.currentTime, seconds / QUIET);
}
