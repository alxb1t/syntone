/**
 * The picture of a track: the rule of `docs/design/spec.md`, section 7, after `docs/design/background/backdrop.js`.
 * The same track has the same picture in both apps.
 */

/** A soft ellipse. */
export interface Field {
  /** Its centre, in % of the width and the height of what is drawn on. */
  x: number;
  y: number;
  /** In the unit of `m`. */
  w: number;
  h: number;
  /** In degrees. */
  rot: number;
  /** Its colour, in OKLCH. The hue may be negative. */
  L: number;
  C: number;
  H: number;
  /** In the middle. It falls to 0 at the edge. */
  alpha: number;
  /** The seconds that one way of its sway takes, across and down. */
  tx: number;
  ty: number;
  /** How far into the first way it starts, 0 to 1. */
  px: number;
  py: number;
}

export interface Backdrop {
  /** In the order in which they are drawn. */
  fields: Field[];
  /** Their diameters, in the unit of `m`. */
  rings: number[];
  /** In %, as the centre of a field. */
  ringCentre: { x: number; y: number };
}

/**
 * `hue` is the one of the track's category, and `m` the shorter side of what is drawn on, in any unit. Without a track
 * there are only the rings.
 */
export function backdrop(id: string | undefined, hue: number, m: number): Backdrop {
  const fields = id === undefined ? [] : fieldsOf(id, hue, m);
  const rings = Array.from({ length: 7 }, (_, i) => (0.36 + 0.22 * i) * m);
  const [{ x, y } = { x: 50, y: 38 }] = fields;
  return { fields, rings, ringCentre: { x, y } };
}

function fieldsOf(id: string, hue: number, m: number): Field[] {
  const draw = mulberry32(fnv1a(id));
  const between = (low: number, high: number) => low + (high - low) * draw();
  return Array.from({ length: 5 }, () => {
    // The order of the draws is part of the rule.
    const x = between(-10, 110);
    const y = between(-5, 105);
    const w = between(0.7, 1.5) * m;
    const h = w * between(0.6, 1);
    const rot = between(0, 180);
    const L = between(0.3, 0.42);
    const C = between(0.05, 0.11);
    const H = hue + between(-35, 35);
    const alpha = between(0.6, 0.9);
    const tx = between(90, 180);
    const ty = between(90, 180);
    const px = between(0, 1);
    const py = between(0, 1);
    return { x, y, w, h, rot, L, C, H, alpha, tx, ty, px, py };
  });
}

/** The hash of a text, 32 bits, over its UTF-16 code units. */
function fnv1a(text: string): number {
  let hash = 2_166_136_261;
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 16_777_619);
  }
  return hash >>> 0;
}

/** Chance that is the same for the same seed, from 0 to under 1. */
function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}
