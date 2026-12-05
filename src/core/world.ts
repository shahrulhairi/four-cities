import { isYearStart, monthOf, TICKS_PER_YEAR } from "./clock";
import { CitizenStore, Edu, NEED_COUNT, NONE, Trait, TRAIT_COUNT } from "./citizens";
import { defaultCities } from "./cities";
import { clamp01 } from "./detmath";
import { EventLog } from "./events";
import { age, buildIndex, createHousehold, logEvent } from "./helpers";
import { familyName, givenName } from "./names";
import { RngStreams, type Rng } from "./rng";
import { Scheduler } from "./scheduler";
import { type ScheduledAction, type World, type WorldConfig } from "./state";
import { censusSystem } from "./systems/census";
import { districtSystem, jobSystem, marketSystem, newScratch, vacancies } from "./systems/economy";
import {
  childDecisionSystem,
  compatibility,
  cultureTraits,
  giveBirth,
  leaveHomeSystem,
  memorySystem,
  mortalitySystem,
  partneringSystem,
  randomOrientation,
  retirementSystem,
  schoolSystem,
  separationSystem,
  upbringingSystem,
} from "./systems/life";
import { needsSystem } from "./systems/needs";
import { cityEventsSystem, outbreakSystem, providenceUpkeep, weatherSystem } from "./systems/providence";

export type { World, WorldConfig } from "./state";
export type { CityYearStats } from "./state";

export function defaultConfig(seed = 1): WorldConfig {
  return { seed, cities: defaultCities() };
}

/** A rough pre-industrial age pyramid: more young than old. */
function foundingAge(rng: Rng): number {
  for (;;) {
    const a = rng.int(0, 79);
    if (rng.next() < 1 - a / 85) return a;
  }
}

export function createWorld(config: WorldConfig): World {
  const rng = new RngStreams(config.seed);
  const world: World = {
    config,
    tick: 0,
    rng,
    citizens: new CitizenStore(8192),
    households: [],
    cities: config.cities.map((c, id) => ({
      id,
      config: c,
      foodStock: c.population * 6,
      foodPriceCents: 100,
      housingStock: 0,
      treasuryCents: c.population * 300,
      modifiers: [],
      jobSlots: [],
      lastHarvest: 0,
      weather: 1,
      weatherEventId: -1,
    })),
    events: new EventLog(),
    scheduler: new Scheduler<ScheduledAction>(),
    stats: config.cities.map(() => []),
    yearCounters: config.cities.map(() => ({ births: 0, deaths: 0 })),
    influence: 50,
    scratch: { ...newScratch(config.cities.length), lastFamine: config.cities.map(() => -999), milestones: config.cities.map(() => 0) },
  };

  const gen = rng.get("genesis");
  const founded = logEvent(world, "world_founded", -1, [], `The world is founded with ${config.cities.length} cities.`, [{ fact: "Architect settings" }], 1);
  const c = world.citizens;

  config.cities.forEach((city, cityId) => {
    const culture = cultureTraits(city.culture);
    const ids: number[] = [];
    for (let i = 0; i < city.population; i++) {
      const a = foundingAge(gen);
      const id = c.add({
        cityId,
        birthTick: -a * TICKS_PER_YEAR - gen.int(0, TICKS_PER_YEAR - 1),
        sex: gen.chance(0.5) ? 1 : 0,
        givenName: givenName(gen, cityId),
        familyName: familyName(gen, cityId),
      });
      for (let t = 0; t < TRAIT_COUNT; t++) c.setTrait(id, t as Trait, clamp01((culture[t] as number) + gen.normalish() * 0.15));
      c.aptitude[id] = clamp01(0.5 + gen.normalish() * 0.18);
      c.health[id] = clamp01(1 - a / 130 + gen.normalish() * 0.05);
      c.cold[id]!.orientation = randomOrientation(gen);
      if (a >= 12 && gen.chance(0.3 + 0.5 * city.culture.education)) c.education[id] = Edu.Primary;
      if (a >= 16 && c.education[id] === Edu.Primary && gen.chance(0.25 + 0.3 * city.culture.education)) c.education[id] = Edu.Secondary;
      if (a >= 16) c.wealthCents[id] = gen.int(20, 120) * 100;
      for (let n = 0; n < NEED_COUNT; n++) c.needs[id * NEED_COUNT + n] = clamp01(0.65 + gen.normalish() * 0.08);
      c.cold[id]!.history.push(founded);
      ids.push(id);
    }
    // Founding families: pair adults, then place children with a plausible mother.
    const adults = ids.filter((id) => age(world, id) >= 18);
    const kids = ids.filter((id) => age(world, id) < 16);
    const used = new Set<number>();
    const families: { mother: number; father: number; h: ReturnType<typeof createHousehold> }[] = [];
    for (const a of adults) {
      if (used.has(a) || c.sex[a] !== 0 || age(world, a) > 65 || !gen.chance(0.75)) continue;
      const partner = adults.find((b) => !used.has(b) && c.sex[b] === 1 && Math.abs(age(world, b) - age(world, a)) <= 8);
      if (partner === undefined) continue;
      used.add(a);
      used.add(partner);
      c.partnerId[a] = partner;
      c.partnerId[partner] = a;
      const compat = compatibility(world, a, partner);
      c.cold[a]!.partnerCompat = compat;
      c.cold[partner]!.partnerCompat = compat;
      families.push({ mother: a, father: partner, h: createHousehold(world, cityId, [a, partner]) });
    }
    for (const a of adults) if (!used.has(a)) createHousehold(world, cityId, [a]);
    for (const k of kids) {
      const ka = age(world, k);
      const fam = families.find((f) => {
        const gap = age(world, f.mother) - ka;
        return gap >= 17 && gap <= 40 && f.h.members.length < 8;
      });
      const target = fam ?? families[gen.int(0, Math.max(0, families.length - 1))];
      if (!target) {
        createHousehold(world, cityId, [k]);
        continue;
      }
      if (fam) {
        c.motherId[k] = fam.mother;
        c.fatherId[k] = fam.father;
        c.cold[fam.mother]!.children.push(k);
        c.cold[fam.father]!.children.push(k);
        c.cold[k]!.familyName = c.cold[fam.father]!.familyName;
      }
      target.h.members.push(k);
      c.householdId[k] = target.h.id;
    }
    // Teenagers 16-17 without a home join a family.
    for (const id of ids) {
      if (c.householdId[id] !== NONE) continue;
      const f = families[gen.int(0, Math.max(0, families.length - 1))];
      if (f) {
        f.h.members.push(id);
        c.householdId[id] = f.h.id;
      } else createHousehold(world, cityId, [id]);
    }
    const homes = world.households.filter((h) => h.cityId === cityId).length;
    world.cities[cityId]!.housingStock = Math.ceil(homes * 1.08);
    for (const h of world.households) if (h.cityId === cityId) h.housed = true;
    // Children of school age start in school if the culture sends them.
    for (const id of ids) {
      const a = age(world, id);
      if (a >= 6 && a <= 11 && gen.chance(0.3 + 0.6 * city.culture.education)) c.inSchool[id] = 1;
    }
  });

  districtSystem(world);
  world.scheduler.schedule(TICKS_PER_YEAR, { kind: "census" });
  return world;
}

/**
 * Advance the world by one month. Systems run in a fixed order.
 * Yearly decisions are spread across the year so the world does not lurch.
 */
export function step(world: World): void {
  world.tick++;
  const idx = buildIndex(world);
  const month = monthOf(world.tick);
  const yearStart = isYearStart(world.tick);

  for (const action of world.scheduler.popDue(world.tick)) {
    if (action.kind === "census") {
      censusSystem(world, idx);
      world.scheduler.schedule(world.tick + TICKS_PER_YEAR, { kind: "census" });
    } else if (action.kind === "birth") {
      giveBirth(world, action.motherId, action.fatherId, action.causeEventId);
    }
  }

  if (yearStart) {
    weatherSystem(world);
    schoolSystem(world, idx);
    retirementSystem(world, idx);
    memorySystem(world);
    districtSystem(world);
  }
  if (month === 3) partneringSystem(world, idx);
  if (month === 5) separationSystem(world, idx);
  if (month === 6) childDecisionSystem(world, idx);
  if (month === 9) leaveHomeSystem(world, idx, vacancies(world));
  if (month === 11) outbreakSystem(world, idx);

  jobSystem(world, idx, world.scratch);
  marketSystem(world, idx, world.scratch);
  needsSystem(world, idx);
  upbringingSystem(world, idx);
  mortalitySystem(world, idx);
  cityEventsSystem(world, idx, world.scratch.lastFamine, world.scratch.milestones);
  providenceUpkeep(world, yearStart);
}

export function runTicks(world: World, n: number): void {
  for (let i = 0; i < n; i++) step(world);
}
