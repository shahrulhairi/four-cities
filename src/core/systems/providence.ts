/**
 * Providence: the player's rare, costly influence on circumstances.
 * Acts change conditions (harvests, disease), never a citizen's decisions.
 */
import { TICKS_PER_YEAR } from "../clock";
import { clamp01 } from "../detmath";
import { logEvent, type TickIndex } from "../helpers";
import type { ModifierKind, World } from "../state";
import { INFLUENCE_MAX, INFLUENCE_PER_YEAR } from "../state";

export interface ProvidenceAct {
  kind: ModifierKind;
  label: string;
  cost: number;
  months: number;
  describe: (city: string) => string;
}

export const PROVIDENCE_ACTS: Record<ModifierKind, ProvidenceAct> = {
  harvest: {
    kind: "harvest",
    label: "Favourable seasons",
    cost: 30,
    months: 24,
    describe: (city) => `Two years of unusually favourable weather began over ${city}.`,
  },
  drought: {
    kind: "drought",
    label: "Drought",
    cost: 40,
    months: 24,
    describe: (city) => `A drought settled over ${city}.`,
  },
  epidemic: {
    kind: "epidemic",
    label: "Epidemic",
    cost: 50,
    months: 9,
    describe: (city) => `A contagious fever broke out in ${city}.`,
  },
};

export type ProvidenceResult = { ok: true; eventId: number } | { ok: false; reason: string };

export function applyProvidence(w: World, cityId: number, kind: ModifierKind): ProvidenceResult {
  const act = PROVIDENCE_ACTS[kind];
  const city = w.cities[cityId];
  if (!city) return { ok: false, reason: "no such city" };
  if (!w.config.sandbox && w.influence < act.cost) return { ok: false, reason: `needs ${act.cost} Influence, have ${Math.floor(w.influence)}` };
  if (!w.config.sandbox) w.influence -= act.cost;
  const eventId = logEvent(w, "providence", cityId, [], act.describe(city.config.name), [{ fact: "an act of Providence (the Observer)", weight: 1 }], 1);
  city.modifiers.push({ kind, untilTick: w.tick + act.months, eventId });
  if (kind === "epidemic") {
    const rng = w.rng.get("providence");
    const c = w.citizens;
    for (let id = 0; id < c.count; id++) {
      if (c.alive[id] && c.cityId[id] === cityId && rng.chance(0.6)) c.health[id] = clamp01(c.health[id]! - 0.15);
    }
  }
  return { ok: true, eventId };
}

/** Yearly: Influence regenerates; expired conditions are cleared. */
export function providenceUpkeep(w: World, yearStart: boolean): void {
  if (yearStart) w.influence = Math.min(INFLUENCE_MAX, w.influence + INFLUENCE_PER_YEAR);
  for (const city of w.cities) city.modifiers = city.modifiers.filter((m) => m.untilTick >= w.tick);
}

/**
 * Natural variation in growing conditions, once a year. Not Providence:
 * every city has good and bad years, more extreme where disasters are likely.
 */
export function weatherSystem(w: World): void {
  const rng = w.rng.get("weather");
  for (const city of w.cities) {
    const risk = city.config.geography.disasterRisk;
    let f = 1 + rng.normalish() * (0.08 + 0.12 * risk);
    if (rng.chance(0.03 + 0.06 * risk)) f -= 0.35; // a failed season
    city.weather = f < 0.3 ? 0.3 : f > 1.4 ? 1.4 : f;
    city.weatherEventId = -1;
    if (city.weather < 0.75) {
      city.weatherEventId = logEvent(w, "weather", city.id, [], `Poor rains in ${city.config.name}: the harvest will be thin this year.`, [
        { fact: `natural variation; ${city.config.name}'s disaster risk ${risk.toFixed(2)}`, weight: 1 },
      ], 0.6);
    } else if (city.weather > 1.2) {
      city.weatherEventId = logEvent(w, "weather", city.id, [], `A bountiful growing year in ${city.config.name}.`, [{ fact: "natural variation", weight: 1 }], 0.5);
    }
  }
}

/**
 * Natural outbreaks, once a year. More likely where people lack homes,
 * healers are few and the climate is harsh. Uses the same epidemic condition
 * as Providence, but the cause recorded is the city's own state.
 */
export function outbreakSystem(w: World, idx: TickIndex): void {
  const rng = w.rng.get("outbreak");
  const c = w.citizens;
  w.cities.forEach((city, cityId) => {
    const ids = idx.byCity[cityId] as number[];
    if (ids.length === 0 || city.modifiers.some((m) => m.kind === "epidemic")) return;
    const homes = w.households.filter((h) => h.cityId === cityId && h.members.length > 0);
    const unhoused = homes.length ? homes.filter((h) => !h.housed).length / homes.length : 0;
    const healers = ids.filter((id) => c.occupation[id] === 3).length;
    const care = Math.min(1, (healers * 120) / ids.length);
    const crowd = Math.min(1, ids.length / 3000);
    const p = 0.015 + 0.04 * city.config.geography.harshness + 0.12 * unhoused + 0.05 * (1 - care) + 0.02 * crowd;
    if (!rng.chance(p)) return;
    const eventId = logEvent(w, "outbreak", cityId, [], `A fever outbreak spread through ${city.config.name}.`, [
      { fact: `${Math.round(unhoused * 100)}% of households without a home`, weight: 0.12 * unhoused },
      { fact: `${healers} healers for ${ids.length} people`, weight: 0.05 * (1 - care) },
      { fact: `harsh climate (${city.config.geography.harshness.toFixed(2)})`, weight: 0.04 * city.config.geography.harshness },
      { fact: "chance", weight: 0.015 },
    ].sort((a, b) => b.weight - a.weight), 0.7);
    city.modifiers.push({ kind: "epidemic", untilTick: w.tick + 6, eventId });
  });
}

/** Emergent city-level events: famine and population milestones. Detected, never invented. */
export function cityEventsSystem(w: World, idx: TickIndex, lastFamine: number[], milestones: number[]): void {
  const c = w.citizens;
  w.cities.forEach((city, cityId) => {
    const ids = idx.byCity[cityId] as number[];
    if (ids.length === 0) return;
    let hungry = 0;
    for (const id of ids) if ((c.hungerMonths[id] as number) >= 2) hungry++;
    const share = hungry / ids.length;
    if (share > 0.2 && w.tick - (lastFamine[cityId] as number) > 2 * TICKS_PER_YEAR) {
      lastFamine[cityId] = w.tick;
      const causes: { fact: string; weight: number; eventId?: number }[] = [];
      const drought = city.modifiers.find((m) => m.kind === "drought");
      if (drought) causes.push({ eventId: drought.eventId, fact: "drought cut the harvest", weight: 0.5 });
      if (city.weatherEventId >= 0 && city.weather < 1) causes.push({ eventId: city.weatherEventId, fact: "poor rains", weight: 0.4 });
      const farmers = ids.filter((id) => c.occupation[id] === 0).length;
      causes.push({ fact: `${farmers} farmers for ${ids.length} people`, weight: 0.3 });
      causes.push({ fact: `food stock ${Math.floor(city.foodStock)} person-months`, weight: 0.2 });
      logEvent(w, "famine", cityId, [], `Famine in ${city.config.name}: ${Math.round(share * 100)}% of people are going hungry.`, causes, 0.8);
    }
    const steps = [250, 500, 750, 1000, 1500, 2000, 3000, 4000, 5000];
    for (const s of steps) {
      if (ids.length >= s && (milestones[cityId] as number) < s) {
        milestones[cityId] = s;
        if (w.tick > 0 && s > 500)
          logEvent(w, "city_milestone", cityId, [], `${city.config.name} has grown to ${s} people.`, [{ fact: "births outpacing deaths", weight: 1 }], 0.6);
      }
    }
  });
}
