import type { Rng } from "./rng";

/** Simple syllable-based names, with a different flavour per city so cities feel distinct. */
const FLAVOURS: string[][] = [
  ["a", "el", "ri", "an", "mae", "lin", "or", "ve", "sa", "tho"],
  ["is", "ko", "mar", "ta", "ne", "ro", "dal", "si", "per", "ul"],
  ["kar", "bru", "dun", "hal", "gra", "tor", "ek", "mor", "sten", "ul"],
  ["da", "fen", "ra", "mo", "wyn", "ce", "lo", "bar", "ty", "ash"],
];

function word(rng: Rng, flavour: number, min: number, max: number): string {
  const syl = FLAVOURS[flavour % FLAVOURS.length] as string[];
  const n = rng.int(min, max);
  let s = "";
  for (let i = 0; i < n; i++) s += rng.pick(syl);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function givenName(rng: Rng, cityId: number): string {
  return word(rng, cityId, 2, 3);
}

export function familyName(rng: Rng, cityId: number): string {
  return word(rng, cityId, 2, 3);
}
