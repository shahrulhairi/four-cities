import { ageAt } from "./clock";
import { NONE, type Memory } from "./citizens";
import type { Cause } from "./events";
import type { EventKind } from "./events";
import type { Household, World } from "./state";

export const ADULT_AGE = 16;

export function age(w: World, id: number): number {
  return ageAt(w.citizens.birthTick[id] as number, w.tick);
}

export function fullName(w: World, id: number): string {
  const c = w.citizens.cold[id];
  return c ? `${c.givenName} ${c.familyName}` : `#${id}`;
}

/** Living citizen ids per city, rebuilt once per tick. */
export interface TickIndex {
  byCity: number[][];
  population: number[];
}

export function buildIndex(w: World): TickIndex {
  const byCity: number[][] = w.cities.map(() => []);
  const c = w.citizens;
  for (let id = 0; id < c.count; id++) if (c.alive[id]) byCity[c.cityId[id] as number]?.push(id);
  return { byCity, population: byCity.map((l) => l.length) };
}

export function logEvent(
  w: World,
  kind: EventKind,
  cityId: number,
  citizenIds: number[],
  summary: string,
  causes: Cause[],
  significance: number,
): number {
  const id = w.events.add({ tick: w.tick, kind, cityId, citizenIds, summary, causes, significance });
  for (const cid of citizenIds) w.citizens.cold[cid]?.history.push(id);
  return id;
}

export function addMemory(w: World, id: number, tag: string, strength: number, eventId?: number): void {
  const cold = w.citizens.cold[id];
  if (!cold) return;
  const m: Memory = { tag, strength, tick: w.tick };
  if (eventId !== undefined) m.eventId = eventId;
  cold.memories.push(m);
  if (cold.memories.length > 12) cold.memories.shift();
}

export function memoryStrength(w: World, id: number, tag: string): number {
  const cold = w.citizens.cold[id];
  if (!cold) return 0;
  let s = 0;
  for (const m of cold.memories) if (m.tag === tag && m.strength > s) s = m.strength;
  return s;
}

export function createHousehold(w: World, cityId: number, members: number[]): Household {
  const h: Household = { id: w.households.length, cityId, members: [], district: 0, housed: false };
  w.households.push(h);
  for (const m of members) moveToHousehold(w, m, h);
  return h;
}

export function moveToHousehold(w: World, id: number, h: Household): void {
  const old = w.citizens.householdId[id] as number;
  if (old !== NONE) {
    const oh = w.households[old];
    if (oh) oh.members = oh.members.filter((m) => m !== id);
  }
  w.citizens.householdId[id] = h.id;
  h.members.push(id);
}

export function household(w: World, id: number): Household | undefined {
  const hid = w.citizens.householdId[id] as number;
  return hid === NONE ? undefined : w.households[hid];
}

export function isCloseKin(w: World, a: number, b: number): boolean {
  const c = w.citizens;
  const ma = c.motherId[a], fa = c.fatherId[a], mb = c.motherId[b], fb = c.fatherId[b];
  if (ma === b || fa === b || mb === a || fb === a) return true;
  if (ma !== NONE && ma === mb) return true;
  if (fa !== NONE && fa === fb) return true;
  return false;
}
