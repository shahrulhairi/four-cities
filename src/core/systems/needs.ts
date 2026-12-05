/**
 * Monthly need updates (food is set by the market) and mood.
 * Needs move toward a target set by each person's real circumstances.
 */
import { Edu, Need, NEED_COUNT, NONE, Occ, Trait } from "../citizens";
import { clamp01 } from "../detmath";
import { ADULT_AGE, age, household, type TickIndex } from "../helpers";
import type { World } from "../state";
import { monthlyCost } from "./life";

const STATUS = [0.35, 0.4, 0.7, 0.8, 0.6, 0.25];
const MOOD_WEIGHTS = [2, 1.5, 1, 1.5, 1, 1, 0.7, 0.7, 0.8, 0.8];
const MOOD_TOTAL = MOOD_WEIGHTS.reduce((a, b) => a + b, 0);

export function needsSystem(w: World, idx: TickIndex): void {
  const c = w.citizens;
  w.cities.forEach((city, cityId) => {
    const ids = idx.byCity[cityId] as number[];
    if (ids.length === 0) return;
    let foodSum = 0;
    for (const id of ids) foodSum += c.need(id, Need.Food);
    const foodSecurity = foodSum / ids.length;
    const epidemic = city.modifiers.some((m) => m.kind === "epidemic" && m.untilTick >= w.tick);
    const cost = monthlyCost(city);
    const toward = (id: number, n: Need, target: number, rate: number) => {
      const v = c.need(id, n);
      c.setNeed(id, n, v + (clamp01(target) - v) * rate);
    };
    for (const id of ids) {
      const a = age(w, id);
      const h = household(w, id);
      const adult = a >= ADULT_AGE;
      const occ = c.occupation[id] as number;
      toward(id, Need.Shelter, h?.housed ? 1 : 0.15, 0.25);
      toward(id, Need.Safety, 0.5 + 0.5 * foodSecurity - (epidemic ? 0.35 : 0), 0.2);
      c.setNeed(id, Need.Health, c.health[id] as number);
      // Financial: months of living costs the household could cover.
      let pool = 0;
      const members = h?.members ?? [id];
      for (const m of members) pool += c.wealthCents[m]!;
      const months = pool / (cost * members.length);
      toward(id, Need.Financial, months / 12, 0.25);
      const busy = occ >= 0 || c.inSchool[id] === 1;
      toward(id, Need.Social, 0.25 + 0.3 * (busy ? 1 : 0) + 0.2 * (members.length > 1 ? 1 : 0) + 0.25 * c.trait(id, Trait.Extraversion), 0.1);
      if (a >= 18) toward(id, Need.Intimacy, c.partnerId[id] !== NONE ? 0.9 : 0.1, 0.03);
      if (a >= 22) {
        const kids = c.cold[id]?.children.filter((k) => c.alive[k]).length ?? 0;
        toward(id, Need.Family, 0.3 + Math.min(0.7, kids * 0.25) + (c.partnerId[id] !== NONE ? 0.15 : 0), 0.04);
      }
      if (adult) {
        const target = occ >= 0 ? 0.4 + 0.5 * (STATUS[occ] as number) : occ === Occ.Retired ? 0.6 : 0.15;
        toward(id, Need.Esteem, target, 0.08);
        toward(id, Need.Fulfilment, 0.25 + 0.15 * (c.education[id] as Edu) + (occ >= 0 ? 0.2 : 0) + 0.15 * c.trait(id, Trait.Openness), 0.05);
      }
      let m = 0;
      for (let n = 0; n < NEED_COUNT; n++) m += c.needs[id * NEED_COUNT + n]! * (MOOD_WEIGHTS[n] as number);
      c.mood[id] = (m / MOOD_TOTAL) * 2 - 1;
    }
  });
}
