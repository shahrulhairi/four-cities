import { ageAt, isYearStart, TICKS_PER_YEAR, yearOf } from "./clock";
import { CitizenStore, NEED_COUNT, Trait, TRAIT_COUNT } from "./citizens";
import { defaultCities, type CityConfig, type CityState, type CultureDials } from "./cities";
import { EventLog } from "./events";
import { familyName, givenName } from "./names";
import { RngStreams, type Rng } from "./rng";
import { Scheduler } from "./scheduler";

export interface WorldConfig {
  seed: number;
  cities: CityConfig[];
}

export type ScheduledAction = { kind: "census" };

export interface CityYearStats {
  year: number;
  population: number;
  births: number;
  deaths: number;
  averageAge: number;
}

export interface World {
  config: WorldConfig;
  tick: number;
  rng: RngStreams;
  citizens: CitizenStore;
  cities: CityState[];
  events: EventLog;
  scheduler: Scheduler<ScheduledAction>;
  /** Per city, one entry per simulated year. */
  stats: CityYearStats[][];
  /** Running counters for the current year, per city. */
  yearCounters: { births: number; deaths: number }[];
}

export function defaultConfig(seed = 1): WorldConfig {
  return { seed, cities: defaultCities() };
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Personality of a founding citizen: drawn from the city's culture dials plus
 * individual variation. Later generations inherit from parents instead (M1).
 */
function foundingTraits(rng: Rng, culture: CultureDials): number[] {
  const t = new Array<number>(TRAIT_COUNT).fill(0.5);
  t[Trait.Openness] = 0.5 + (culture.education - 0.5) * 0.4 - (culture.tradition - 0.5) * 0.3;
  t[Trait.Conscientiousness] = 0.5 + (culture.education - 0.5) * 0.3 + (culture.tradition - 0.5) * 0.2;
  t[Trait.Extraversion] = 0.5;
  t[Trait.Agreeableness] = 0.5 + (culture.trust - 0.5) * 0.3;
  t[Trait.Stability] = 0.5 + (culture.trust - 0.5) * 0.2;
  t[Trait.Ambition] = 0.5 + (culture.ambition - 0.5) * 0.5;
  t[Trait.RiskAppetite] = 0.5 + (culture.ambition - 0.5) * 0.3 - (culture.tradition - 0.5) * 0.3;
  return t.map((v) => clamp01(v + rng.normalish() * 0.15));
}

/** A rough pre-industrial age pyramid: more young than old. */
function foundingAge(rng: Rng): number {
  for (;;) {
    const age = rng.int(0, 79);
    if (rng.next() < 1 - age / 90) return age;
  }
}

export function createWorld(config: WorldConfig): World {
  const rng = new RngStreams(config.seed);
  const world: World = {
    config,
    tick: 0,
    rng,
    citizens: new CitizenStore(4096),
    cities: config.cities.map((c, id) => ({ id, config: c, foodStock: c.population * 6 })),
    events: new EventLog(),
    scheduler: new Scheduler<ScheduledAction>(),
    stats: config.cities.map(() => []),
    yearCounters: config.cities.map(() => ({ births: 0, deaths: 0 })),
  };

  const gen = rng.get("genesis");
  const founded = world.events.add({
    tick: 0,
    kind: "world_founded",
    cityId: -1,
    citizenIds: [],
    summary: `The world is founded with ${config.cities.length} cities (seed ${config.seed}).`,
    causes: [{ fact: "Architect settings" }],
    significance: 1,
  });

  config.cities.forEach((city, cityId) => {
    for (let i = 0; i < city.population; i++) {
      const age = foundingAge(gen);
      const id = world.citizens.add({
        cityId,
        birthTick: -age * TICKS_PER_YEAR - gen.int(0, TICKS_PER_YEAR - 1),
        sex: gen.chance(0.5) ? 1 : 0,
        givenName: givenName(gen, cityId),
        familyName: familyName(gen, cityId),
      });
      foundingTraits(gen, city.culture).forEach((v, t) => world.citizens.setTrait(id, t as Trait, v));
      world.citizens.aptitude[id] = clamp01(0.5 + gen.normalish() * 0.18);
      world.citizens.health[id] = clamp01(1 - age / 120 + gen.normalish() * 0.05);
      world.citizens.wealthCents[id] = gen.int(0, 50) * 100 * 100;
      for (let n = 0; n < NEED_COUNT; n++) world.citizens.needs[id * NEED_COUNT + n] = clamp01(0.6 + gen.normalish() * 0.1);
      world.citizens.cold[id]?.history.push(founded);
    }
  });

  world.scheduler.schedule(TICKS_PER_YEAR, { kind: "census" });
  return world;
}

// ---------------------------------------------------------------------------
// Systems. Each runs in a fixed order every tick. M0 has only ageing and
// mortality, enough to exercise the clock, scheduler, randomness and event log.
// ---------------------------------------------------------------------------

/** Annual chance of death by age, pre-industrial baseline. */
function annualMortality(age: number): number {
  if (age < 5) return 0.03;
  if (age < 15) return 0.004;
  if (age < 50) return 0.006;
  if (age < 65) return 0.015;
  if (age < 75) return 0.04;
  if (age < 85) return 0.1;
  return 0.25;
}

function mortalitySystem(world: World): void {
  const rng = world.rng.get("mortality");
  const c = world.citizens;
  for (let id = 0; id < c.count; id++) {
    if (!c.alive[id]) continue;
    const age = ageAt(c.birthTick[id] as number, world.tick);
    const city = world.cities[c.cityId[id] as number] as CityState;
    const harshness = city.config.geography.harshness;
    const health = c.health[id] as number;
    // Health slowly declines with age; harsh places wear people down faster.
    if (age > 30) c.health[id] = clamp01(health - (0.0006 + harshness * 0.0004) * (age / 50));
    const monthly = (annualMortality(age) * (0.7 + 0.6 * harshness) * (1.5 - health)) / TICKS_PER_YEAR;
    if (rng.chance(monthly)) killCitizen(world, id, age < 5 ? "childhood illness" : age >= 65 ? "old age" : "illness", [
      { fact: `age ${age}`, weight: 0.5 },
      { fact: `health ${health.toFixed(2)}`, weight: 0.3 },
      { fact: `${city.config.name} harshness ${harshness.toFixed(2)}`, weight: 0.2 },
    ]);
  }
}

export function killCitizen(world: World, id: number, cause: string, causes: { fact: string; weight: number }[]): void {
  const c = world.citizens;
  c.alive[id] = 0;
  const cold = c.cold[id];
  const cityId = c.cityId[id] as number;
  const age = ageAt(c.birthTick[id] as number, world.tick);
  const evId = world.events.add({
    tick: world.tick,
    kind: "death",
    cityId,
    citizenIds: [id],
    summary: `${cold?.givenName} ${cold?.familyName} died of ${cause}, aged ${age}.`,
    causes,
    significance: 0.2,
  });
  if (cold) {
    cold.deathTick = world.tick;
    cold.causeOfDeath = cause;
    cold.history.push(evId);
  }
  (world.yearCounters[cityId] as { deaths: number }).deaths++;
}

function censusSystem(world: World): void {
  const c = world.citizens;
  world.cities.forEach((city, cityId) => {
    let pop = 0;
    let ageSum = 0;
    for (let id = 0; id < c.count; id++) {
      if (c.alive[id] && c.cityId[id] === cityId) {
        pop++;
        ageSum += ageAt(c.birthTick[id] as number, world.tick);
      }
    }
    const counters = world.yearCounters[cityId] as { births: number; deaths: number };
    world.stats[cityId]?.push({
      year: yearOf(world.tick) - 1,
      population: pop,
      births: counters.births,
      deaths: counters.deaths,
      averageAge: pop > 0 ? ageSum / pop : 0,
    });
    counters.births = 0;
    counters.deaths = 0;
    void city;
  });
}

/** Advance the world by one month. */
export function step(world: World): void {
  world.tick++;
  for (const action of world.scheduler.popDue(world.tick)) {
    if (action.kind === "census") {
      censusSystem(world);
      world.scheduler.schedule(world.tick + TICKS_PER_YEAR, { kind: "census" });
    }
  }
  mortalitySystem(world);
  if (isYearStart(world.tick)) {
    // Yearly systems arrive in M1 (school years, partnering seasons).
  }
}

export function runTicks(world: World, n: number): void {
  for (let i = 0; i < n; i++) step(world);
}
