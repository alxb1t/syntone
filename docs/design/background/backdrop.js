// syntone: the background rule, reference implementation.
// Deterministic: the same track id gives the same picture on both surfaces.
// The Swift port must reproduce backdrop.test-vector.json exactly (to 1e-9).
//
//   id   track id (string). Hashed over its UTF-16 code units.
//   hue  the category's hue in degrees (see CATEGORY_HUE).
//   m    the shorter side of the area being drawn, in px or pt.
//
// Returns five fields and seven ring diameters. Positions are percentages of
// the area's width and height; sizes are in the unit of m.

export const CATEGORY_HUE = { Electronic: 200, Classical: 25, Cinematic: 285 };
// Categories added later take these hues, in order. Never use 55 to 95 (the accent's band).
export const NEXT_HUES = [150, 330, 240, 110, 0];

export function backdrop(id, hue, m) {
  // FNV-1a, 32 bit
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // mulberry32
  let a = h >>> 0;
  const r = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const u = (lo, hi) => lo + (hi - lo) * r();

  const fields = [];
  for (let i = 0; i < 5; i++) {
    // The order of these draws is part of the rule. Do not reorder.
    const x = u(-10, 110);       // centre, % of width
    const y = u(-5, 105);        // centre, % of height
    const d = u(0.7, 1.5) * m;   // width of the ellipse
    const k = u(0.6, 1);         // height = d * k
    const rot = u(0, 180);       // degrees
    const L = u(0.3, 0.42);      // OKLCH lightness
    const C = u(0.05, 0.11);     // OKLCH chroma
    const H = hue + u(-35, 35);  // OKLCH hue, may be negative
    const alpha = u(0.6, 0.9);   // at the centre; falls linearly to 0 at the edge
    const tx = u(90, 180);       // seconds, one way, x sway
    const ty = u(90, 180);       // seconds, one way, y sway
    const px = u(0, 1);          // phase x: start at px * tx into the sway
    const py = u(0, 1);          // phase y
    fields.push({ x, y, w: d, h: d * k, rot, L, C, H, alpha, tx, ty, px, py });
  }
  const rings = [0, 1, 2, 3, 4, 5, 6].map((i) => (0.36 + 0.22 * i) * m); // diameters
  return { fields, rings, ringCentre: { x: fields[0].x, y: fields[0].y } };
}

// Drawing, in order:
//   1. fill with bg-0 (#14110F)
//   2. each field: an ellipse w × h centred at (x%, y%), rotated rot degrees, filled with a
//      radial gradient from oklch(L C H / alpha) at the centre to the same colour at alpha 0
//      at the edge. Plain alpha blending, never additive.
//   3. each ring: a circle of that diameter centred at ringCentre, 1 px, #F2ECE4 at 6%
//   4. scrim: #14110F at 40% over everything (68% while the picker is open)
//
// Motion: each field's centre sways ±6% of its own w on x and, separately, ±6% of its own h
// on y, ease-in-out, alternating; one way takes tx (ty) seconds; it starts px*tx (py*ty)
// seconds in. Never tie it to the beat. Paused: freeze, saturation 25%, brightness 70%, 1.2 s.
// Reduce Motion: no sway. No track playing: rings only, centred at 50% / 38%.
