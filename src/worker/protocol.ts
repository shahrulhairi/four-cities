/**
 * Messages between the UI (main thread) and the simulation (worker).
 * The UI never touches simulation memory: it sends commands and receives views.
 */
import type { SpeedName } from "../core/clock";
import type { SimEvent } from "../core/events";
import type { CityYearStats, ModifierKind } from "../core/state";

export type ViewRequest =
  | { kind: "none" }
  | { kind: "city"; cityId: number }
  | { kind: "citizen"; id: number }
  | { kind: "tree"; id: number }
  | { kind: "why"; eventId: number }
  | { kind: "search"; query: string; cityId: number };

export type Command =
  | { type: "new_world"; seed: number; sandbox?: boolean }
  | { type: "set_speed"; speed: SpeedName }
  | { type: "step"; ticks: number }
  | { type: "views"; views: ViewRequest[] }
  | { type: "follow"; id: number | null }
  | { type: "providence"; cityId: number; kind: ModifierKind }
  | { type: "save" }
  | { type: "load" }
  | { type: "hash" };

export interface CitySummary {
  name: string;
  preset: string;
  population: number;
  latest: CityYearStats | null;
  history: { year: number; population: number; literacy: number; wellbeing: number; foodSecurity: number }[];
  foodPrice: number;
  conditions: { kind: ModifierKind; monthsLeft: number }[];
  weather: number;
}

export interface OverviewView {
  kind: "overview";
  tick: number;
  seed: number;
  speed: SpeedName;
  influence: number;
  sandbox: boolean;
  cities: CitySummary[];
  followed: { id: number; name: string } | null;
}

export interface CityView {
  kind: "city";
  cityId: number;
  /** Parallel arrays, one entry per living citizen. */
  ids: number[];
  household: number[];
  district: number[];
  occupation: number[];
  age: number[];
  /** 0 none, 1 primary, 2 secondary. */
  education: number[];
  inSchool: number[];
  /** -1..1 */
  mood: number[];
  /** 1 if the citizen's household has a home. */
  housed: number[];
  jobSlots: number[];
  jobFilled: number[];
  housing: number;
  households: number;
  treasury: number;
  foodStock: number;
  notable: { id: number; name: string; note: string }[];
}

export interface PersonRef {
  id: number;
  name: string;
  alive: boolean;
  age: number;
}

export interface CitizenView {
  kind: "citizen";
  id: number;
  name: string;
  alive: boolean;
  age: number;
  sex: string;
  orientation: string;
  city: string;
  cityId: number;
  occupation: string;
  education: string;
  inSchool: boolean;
  wealth: number;
  health: number;
  mood: number;
  aptitude: number;
  traits: { name: string; value: number }[];
  needs: { name: string; value: number }[];
  memories: { tag: string; strength: number }[];
  partner: PersonRef | null;
  mother: PersonRef | null;
  father: PersonRef | null;
  children: PersonRef[];
  household: PersonRef[];
  history: SimEvent[];
  causeOfDeath: string | null;
  followed: boolean;
}

export interface TreeNode {
  id: number;
  name: string;
  alive: boolean;
  born: number;
  died: number | null;
  gen: number; // 0 = root, -1 parents, -2 grandparents, 1 children, 2 grandchildren
  parents: number[];
}

export interface TreeView {
  kind: "tree";
  rootId: number;
  nodes: TreeNode[];
}

export interface WhyView {
  kind: "why";
  event: SimEvent;
  chain: SimEvent[];
  people: PersonRef[];
}

export interface SearchView {
  kind: "search";
  results: PersonRef[];
}

export type DetailView = CityView | CitizenView | TreeView | WhyView | SearchView;

export type Reply =
  | { type: "overview"; view: OverviewView }
  | { type: "details"; views: (DetailView | null)[] }
  | { type: "events"; events: SimEvent[] }
  | { type: "notice"; text: string }
  | { type: "hash"; tick: number; hash: string };
