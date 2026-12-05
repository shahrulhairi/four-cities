/**
 * Walkers: the visible day of every citizen, derived from real simulation state.
 *
 * The simulation runs in months, so a walker's day is presentation only. Everything about the
 * walk comes from the citizen: their home is their household's house (or the camp if the
 * household has no home), their destination is their real job, school or the market square,
 * and what they carry follows their work. Nothing here feeds back into the simulation.
 */
import type { CityView } from "../../worker/protocol";
import { bend, DISTRICTS, foot, hash01, lengths, pointAt, type Pt, type SiteKind, type TownLayout } from "./layout";

/** Seconds of real time for one shown day. */
export const DAY_SECONDS = 56;

export type Carry = 0 | 1 | 2 | 3 | 4; // none, sack, log, basket, stone
export type Anim = "stand" | "bend" | "play";
export type Role = "farmer" | "builder" | "teacher" | "healer" | "trader" | "labourer" | "retired" | "idle" | "pupil" | "child";

export interface House {
  x: number;
  y: number;
  district: number;
  household: number; // -1 empty
  kind: "home" | "empty" | "frame";
}

/**
 * Keeps each household in the same house across updates, so families do not jump around
 * the map every month. A household gives up its house only when it dissolves or moves district.
 */
export class HouseBook {
  private slotOf = new Map<number, { d: number; slot: number }>();
  private used: Set<number>[] = Array.from({ length: DISTRICTS }, () => new Set());
  houses: { d: number; slot: number; household: number; kind: House["kind"] }[] = [];
  needed: number[] = new Array(DISTRICTS).fill(0);

  sync(view: CityView): void {
    const housed = new Map<number, number>();
    for (let i = 0; i < view.ids.length; i++) if (view.housed[i]) housed.set(view.household[i]!, view.district[i]!);
    for (const [hh, s] of this.slotOf) {
      if (housed.get(hh) !== s.d) {
        this.slotOf.delete(hh);
        this.used[s.d]!.delete(s.slot);
      }
    }
    const take = (d: number) => {
      const u = this.used[d]!;
      let s = 0;
      while (u.has(s)) s++;
      u.add(s);
      return s;
    };
    for (const [hh, d] of [...housed].sort((a, b) => a[0] - b[0])) {
      if (!this.slotOf.has(hh)) this.slotOf.set(hh, { d, slot: take(d) });
    }
    this.houses = [...this.slotOf].map(([hh, s]) => ({ d: s.d, slot: s.slot, household: hh, kind: "home" as const }));
    // empty homes and homes under construction take the next free plots (not remembered)
    const extra = this.used.map((u) => new Set(u));
    const takeExtra = (d: number) => {
      const u = extra[d]!;
      let s = 0;
      while (u.has(s)) s++;
      u.add(s);
      return s;
    };
    const empties = Math.max(0, Math.min(400, view.housing - housed.size));
    for (let e = 0; e < empties; e++) {
      const d = (e * 7 + 2) % DISTRICTS;
      this.houses.push({ d, slot: takeExtra(d), household: -1, kind: "empty" });
    }
    const builders = view.jobFilled[1] ?? 0;
    const frames = builders > 0 ? Math.min(4, Math.max(view.households - view.housing, 0) + (builders > 3 ? 1 : 0)) : 0;
    for (let f = 0; f < frames; f++) {
      const d = f % 3; // poorer districts are where new homes go up
      this.houses.push({ d, slot: takeExtra(d), household: -1, kind: "frame" });
    }
    this.needed = extra.map((u) => (u.size ? Math.max(...u) + 1 : 0));
  }

  slot(household: number): { d: number; slot: number } | undefined {
    return this.slotOf.get(household);
  }
}

/** Round needed plots up so the layout is rebuilt only every few dozen new homes. */
export function plotBudget(needed: number[]): number[] {
  return needed.map((n) => Math.max(24, Math.ceil((n + 6) / 24) * 24));
}

export function roleOf(view: CityView, i: number): Role | null {
  const age = view.age[i]!;
  const occ = view.occupation[i]!;
  if (age < 4) return null; // little ones stay indoors
  if (occ >= 0) return (["farmer", "builder", "teacher", "healer", "trader", "labourer"] as const)[occ]!;
  if (occ === -2) return "retired";
  if (age < 16) return view.inSchool[i] ? "pupil" : "child";
  return "idle";
}

export const ROLE_LABEL: Record<Role, string> = {
  farmer: "Farmer",
  builder: "Builder",
  teacher: "Teacher",
  healer: "Healer",
  trader: "Trader",
  labourer: "Labourer",
  retired: "Retired",
  idle: "Looking for work",
  pupil: "Pupil",
  child: "Child",
};

const PLACE_NAME: Record<SiteKind, string> = {
  fieldsA: "the fields",
  fieldsB: "the fields",
  yard: "the builders' yard",
  forest: "the woods",
  quarry: "the quarry",
  dock: "the dock",
  school: "school",
  healer: "the healer's house",
  market: "the market square",
};

export interface Agent {
  id: number;
  index: number;
  role: Role;
  route: Pt[];
  cum: number[];
  len: number;
  speed: number;
  offset: number;
  anim: Anim;
  carryOut: Carry;
  carryBack: Carry;
  place: SiteKind | "home";
  homeless: boolean;
  household: number;
}

export interface AgentState {
  x: number;
  y: number;
  visible: boolean;
  moving: boolean;
  /** Walking towards the end of the route (to work) rather than back. */
  outbound: boolean;
  carry: Carry;
  facing: 1 | -1;
  anim: Anim;
  doing: string;
}

/** Plan every visible citizen's day. */
export function planAgents(view: CityView, layout: TownLayout, book: HouseBook, frames: Pt[]): Agent[] {
  const agents: Agent[] = [];
  const sq = layout.square;
  for (let i = 0; i < view.ids.length; i++) {
    const role = roleOf(view, i);
    if (!role) continue;
    const id = view.ids[i]!;
    const hh = view.household[i]!;
    const r = (k: number) => hash01(id, k, 7);
    const slot = view.housed[i] ? book.slot(hh) : undefined;
    const plot = slot ? layout.districts[slot.d]?.plots[slot.slot] : undefined;
    const homeless = !plot;
    // home leg: doorstep -> street -> square edge
    let homeLeg: Pt[];
    let home: Pt;
    if (plot) {
      home = { x: plot.x + (r(1) - 0.5) * 6, y: plot.y + 6 };
      const street = layout.districts[slot!.d]!.street;
      const f = foot(street, home);
      homeLeg = [home, ...street.slice(0, f.index + 1).reverse()];
    } else {
      home = { x: layout.camp.x + (r(1) - 0.5) * 70, y: layout.camp.y + (r(2) - 0.5) * 30 };
      homeLeg = [home, ...[...layout.sites.yard.road].reverse()];
    }

    let place: SiteKind | "home" = "market";
    let anim: Anim = "stand";
    let carryOut: Carry = 0, carryBack: Carry = 0;
    let spot: Pt | null = null;
    switch (role) {
      case "farmer":
        place = id % 2 === 0 ? "fieldsA" : "fieldsB";
        anim = "bend";
        carryBack = 1;
        break;
      case "builder":
        if (frames.length > 0) {
          const fr = frames[id % frames.length]!;
          spot = { x: fr.x + (r(3) - 0.5) * 40, y: fr.y + 4 + r(4) * 10 };
          place = "home";
        } else place = "yard";
        anim = "bend";
        carryOut = 2;
        break;
      case "teacher":
        place = "school";
        break;
      case "pupil":
        place = "school";
        anim = "play";
        break;
      case "healer":
        place = "healer";
        break;
      case "trader":
        place = id % 2 === 0 ? "market" : "dock";
        carryOut = 3;
        carryBack = 3;
        break;
      case "labourer":
        place = id % 3 === 0 ? "quarry" : "forest";
        anim = "bend";
        carryBack = place === "quarry" ? 4 : 2;
        break;
      case "child":
        place = "home";
        anim = "play";
        spot = { x: home.x + (r(5) - 0.5) * 50, y: home.y + 8 + r(6) * 16 };
        break;
      case "retired":
        // most elders keep near home; some spend the day on the square
        if (r(12) < 0.7) {
          place = "home";
          spot = { x: home.x + (r(5) - 0.5) * 24, y: home.y + 6 + r(6) * 8 };
        }
        break;
      default: {
        // people without work go where work might be
        const tries: SiteKind[] = ["market", "yard", "dock", "fieldsA", "forest", "market"];
        place = tries[Math.floor(r(13) * tries.length)]!;
      }
    }

    let route: Pt[];
    if (place === "home") {
      // builders at a new house, children playing near home
      route = role === "child" || role === "retired" ? [home, spot!] : [...homeLeg, sq, ...bend(sq, spot!, 30)];
    } else {
      const site = layout.sites[place];
      const spots = site.spots;
      spot = spots[(id * 7 + i) % spots.length]!;
      const jitter = { x: spot.x + (r(8) - 0.5) * 8, y: spot.y + (r(9) - 0.5) * 6 };
      route = place === "market" ? [...homeLeg, jitter] : [...homeLeg, sq, ...site.road, jitter];
    }
    if (homeless && place === "yard") route = [home, layout.sites.yard.spots[id % layout.sites.yard.spots.length]!];
    const cum = lengths(route);
    const len = cum[cum.length - 1]!;
    agents.push({
      id,
      index: i,
      role,
      route,
      cum,
      len,
      speed: Math.max(34, len / (0.27 * DAY_SECONDS)),
      offset: r(10) * 0.14 + (role === "child" ? r(11) * 0.4 : 0),
      anim,
      carryOut,
      carryBack,
      place,
      homeless,
      household: hh,
    });
  }
  return agents;
}

const OUT_START = 0.06;
const WORK_START = 0.36;
const BACK_START = 0.64;
const HOME_AT = 0.95;

/** Where an agent is at time t (seconds). Writes into `s` to avoid garbage. */
export function agentAt(a: Agent, t: number, s: AgentState): AgentState {
  let p = t / DAY_SECONDS + a.offset;
  p -= Math.floor(p);
  const placeName = a.place === "home" ? (a.role === "builder" ? "a new house" : "home") : PLACE_NAME[a.place];
  const pt = s as unknown as Pt;
  s.anim = "stand";
  s.carry = 0;
  s.moving = false;
  s.visible = true;
  if (p < OUT_START || p >= HOME_AT) {
    s.visible = a.role === "child" && p < 0.02; // a few children still out at dusk
    pointAt(a.route, a.cum, 0, pt);
    s.doing = a.homeless ? "Sleeping rough at the camp" : "At home";
    return s;
  }
  if (p < BACK_START) {
    const d = (p - OUT_START) * DAY_SECONDS * a.speed;
    if (d < a.len) {
      const prevX = s.x;
      pointAt(a.route, a.cum, d, pt);
      s.moving = true;
      s.outbound = true;
      s.carry = a.carryOut;
      s.facing = s.x >= prevX ? 1 : -1;
      s.doing = `Walking to ${placeName}`;
      return s;
    }
    pointAt(a.route, a.cum, a.len, pt);
    if (p > WORK_START - 0.1) {
      // at work: small shuffles keep the scene alive
      const k = Math.sin(t * 0.7 + a.id) * 0.5 + 0.5;
      if (a.anim === "play") {
        s.x += Math.sin(t * 1.9 + a.id) * 7;
        s.y += Math.cos(t * 1.3 + a.id * 3) * 3;
        s.moving = true;
        s.facing = Math.cos(t * 1.9 + a.id) > 0 ? 1 : -1;
      } else {
        s.x += (k - 0.5) * 4;
        s.anim = a.anim === "bend" && Math.sin(t * 1.1 + a.id * 0.37) > -0.3 ? "bend" : "stand";
      }
    }
    s.doing = workText(a, placeName);
    return s;
  }
  const back = (p - BACK_START) * DAY_SECONDS * a.speed;
  if (back < a.len) {
    const prevX = s.x;
    pointAt(a.route, a.cum, a.len - back, pt);
    s.moving = true;
    s.outbound = false;
    s.carry = a.carryBack;
    s.facing = s.x >= prevX ? 1 : -1;
    s.doing = a.carryBack ? `Carrying ${CARRY_NAME[a.carryBack]} home from ${placeName}` : `Walking home from ${placeName}`;
    return s;
  }
  pointAt(a.route, a.cum, 0, pt);
  s.visible = false;
  s.doing = a.homeless ? "Sleeping rough at the camp" : "At home";
  return s;
}

const CARRY_NAME: Record<number, string> = { 1: "a sack of grain", 2: "timber", 3: "a basket of goods", 4: "stone" };

function workText(a: Agent, place: string): string {
  switch (a.role) {
    case "farmer":
      return "Working in the fields";
    case "builder":
      return a.place === "home" ? "Building a new house" : "Working at the builders' yard";
    case "teacher":
      return "Teaching at the school";
    case "pupil":
      return "At school";
    case "healer":
      return "Tending the sick";
    case "trader":
      return a.place === "dock" ? "Trading at the dock" : "Selling at the market";
    case "labourer":
      return a.place === "quarry" ? "Cutting stone at the quarry" : "Felling trees in the woods";
    case "retired":
      return a.place === "home" ? "Sitting outside their home" : "Passing the day on the square";
    case "child":
      return "Playing near home";
    default:
      return `Looking for work at ${place}`;
  }
}

export function newState(): AgentState {
  return { x: 0, y: 0, visible: false, moving: false, outbound: true, carry: 0, facing: 1, anim: "stand", doing: "" };
}
