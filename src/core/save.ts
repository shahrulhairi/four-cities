/**
 * Save and load. A save is a versioned plain object: hot arrays as raw
 * typed-array copies, everything else as JSON-safe data. Loading a save and
 * continuing gives exactly the same world as never having saved.
 */
import { CitizenStore } from "./citizens";
import { EventLog } from "./events";
import type { RngState } from "./rng";
import { RngStreams } from "./rng";
import { Scheduler, type Scheduled } from "./scheduler";
import type { ScheduledAction, World } from "./state";

export const SAVE_VERSION = 1;

type Hot = Record<string, ArrayBufferView>;

export interface SaveData {
  version: number;
  savedTick: number;
  config: World["config"];
  tick: number;
  rng: Record<string, RngState>;
  citizens: { count: number; capacity: number; hot: Hot; cold: World["citizens"]["cold"] };
  households: World["households"];
  cities: World["cities"];
  events: World["events"]["events"];
  scheduler: { seq: number; items: Scheduled<ScheduledAction>[] };
  stats: World["stats"];
  yearCounters: World["yearCounters"];
  influence: number;
  scratch: World["scratch"];
}

const HOT_FIELDS = [
  "alive", "cityId", "birthTick", "sex", "health", "mood", "aptitude", "education", "inSchool", "hungerMonths",
  "occupation", "householdId", "motherId", "fatherId", "partnerId", "wealthCents", "traits", "needs",
] as const;

const clone = <T>(v: T): T => structuredClone(v);

export function saveWorld(w: World): SaveData {
  const c = w.citizens;
  const hot: Hot = {};
  for (const f of HOT_FIELDS) {
    const arr = c[f] as unknown as { slice(): ArrayBufferView };
    hot[f] = arr.slice();
  }
  return {
    version: SAVE_VERSION,
    savedTick: w.tick,
    config: clone(w.config),
    tick: w.tick,
    rng: w.rng.snapshot(),
    citizens: { count: c.count, capacity: c.capacity, hot, cold: clone(c.cold) },
    households: clone(w.households),
    cities: clone(w.cities),
    events: clone(w.events.events),
    scheduler: clone(w.scheduler.toJSON()),
    stats: clone(w.stats),
    yearCounters: clone(w.yearCounters),
    influence: w.influence,
    scratch: clone(w.scratch),
  };
}

export function loadWorld(s: SaveData): World {
  if (s.version !== SAVE_VERSION) throw new Error(`save version ${s.version} is not supported (expected ${SAVE_VERSION})`);
  const rng = new RngStreams(s.config.seed);
  rng.restore(s.rng);
  const c = new CitizenStore(s.citizens.capacity);
  c.count = s.citizens.count;
  for (const f of HOT_FIELDS) {
    const target = c[f] as unknown as { set(a: ArrayLike<number>): void };
    target.set(s.citizens.hot[f] as unknown as ArrayLike<number>);
  }
  c.cold = clone(s.citizens.cold);
  const events = new EventLog();
  events.events = clone(s.events);
  return {
    config: clone(s.config),
    tick: s.tick,
    rng,
    citizens: c,
    households: clone(s.households),
    cities: clone(s.cities),
    events,
    scheduler: Scheduler.fromJSON(clone(s.scheduler)),
    stats: clone(s.stats),
    yearCounters: clone(s.yearCounters),
    influence: s.influence,
    scratch: clone(s.scratch),
  };
}
