import type { CitizenStore } from "./citizens";
import type { CityConfig } from "./cities";
import type { EventLog } from "./events";
import type { RngStreams } from "./rng";
import type { Scheduler } from "./scheduler";

export interface WorldConfig {
  seed: number;
  cities: CityConfig[];
  /** Sandbox: Providence costs no Influence. */
  sandbox?: boolean;
}

export type ScheduledAction =
  | { kind: "census" }
  | { kind: "birth"; motherId: number; fatherId: number; causeEventId: number };

export interface Household {
  id: number;
  cityId: number;
  members: number[];
  /** 0 (poorest) .. DISTRICTS-1 (richest), refreshed yearly from household wealth. */
  district: number;
  housed: boolean;
}

export const DISTRICTS = 6;

export type ModifierKind = "harvest" | "drought" | "epidemic";

export interface CityModifier {
  kind: ModifierKind;
  untilTick: number;
  /** The Providence event that caused it, cited by everything it affects. */
  eventId: number;
}

export interface CityState {
  id: number;
  config: CityConfig;
  foodStock: number; // person-months
  foodPriceCents: number;
  housingStock: number; // homes
  treasuryCents: number;
  modifiers: CityModifier[];
  /** Job slots per occupation, recomputed monthly. */
  jobSlots: number[];
  /** Food produced last month, for display. */
  lastHarvest: number;
  /** This year's growing conditions, natural variation around 1. */
  weather: number;
  /** The event that recorded an unusual year, cited by its consequences. */
  weatherEventId: number;
}

export interface CityYearStats {
  year: number;
  population: number;
  births: number;
  deaths: number;
  averageAge: number;
  employment: number; // share of working-age adults with a job
  literacy: number; // share of 15+ with at least primary schooling
  averageWealth: number; // coins per adult
  foodSecurity: number; // average food need, 0..1
  wellbeing: number; // average mood mapped to 0..1
  households: number;
}

export interface YearCounters {
  births: number;
  deaths: number;
}

export interface World {
  config: WorldConfig;
  tick: number;
  rng: RngStreams;
  citizens: CitizenStore;
  households: Household[];
  cities: CityState[];
  events: EventLog;
  scheduler: Scheduler<ScheduledAction>;
  stats: CityYearStats[][];
  yearCounters: YearCounters[];
  influence: number;
  /** Working values that systems carry between ticks. Part of the save. */
  scratch: {
    wages: number[][];
    lastFamine: number[];
    milestones: number[];
  };
}

export const INFLUENCE_MAX = 100;
export const INFLUENCE_PER_YEAR = 10;
