/**
 * Messages between the UI (main thread) and the simulation (worker).
 * The UI never touches simulation memory: it sends commands and receives views.
 */
import type { SpeedName } from "../core/clock";
import type { CityYearStats } from "../core/world";
import type { SimEvent } from "../core/events";

export type Command =
  | { type: "new_world"; seed: number }
  | { type: "set_speed"; speed: SpeedName }
  | { type: "step"; ticks: number }
  | { type: "subscribe"; view: ViewRequest }
  | { type: "hash" };

export type ViewRequest = { kind: "overview" } | { kind: "citizen"; id: number };

export interface OverviewView {
  kind: "overview";
  tick: number;
  cities: { name: string; population: number; history: CityYearStats[] }[];
}

export interface CitizenView {
  kind: "citizen";
  id: number;
  name: string;
  alive: boolean;
  age: number;
  cityId: number;
  traits: number[];
  history: SimEvent[];
}

export type Reply =
  | { type: "ready"; tick: number }
  | { type: "view"; view: OverviewView | CitizenView }
  | { type: "events"; events: SimEvent[] }
  | { type: "hash"; tick: number; hash: string };
