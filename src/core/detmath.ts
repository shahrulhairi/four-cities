/**
 * Deterministic maths. Math.exp, Math.pow, Math.log and the trig functions
 * may round differently between browsers, which would make the same seed give
 * different worlds. +, -, *, / and Math.sqrt are exactly specified, so these
 * helpers are built from those only.
 */

const LN2 = 0.6931471805599453;

/** e^x using range reduction and a Taylor series. Accurate to ~1e-15 relative. */
export function dexp(x: number): number {
  if (x > 700) return Infinity;
  if (x < -700) return 0;
  // x = k*ln2 + r, |r| <= ln2/2
  const k = Math.round(x / LN2);
  const r = x - k * LN2;
  let term = 1;
  let sum = 1;
  for (let i = 1; i < 18; i++) {
    term = (term * r) / i;
    sum += term;
  }
  // multiply by 2^k exactly
  let p = 1;
  const base = k >= 0 ? 2 : 0.5;
  for (let i = 0, n = k >= 0 ? k : -k; i < n; i++) p *= base;
  return sum * p;
}

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
