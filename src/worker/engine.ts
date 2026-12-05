/**
 * The simulation host. Pure logic with no worker or DOM APIs, so it can be
 * driven from a Web Worker in the browser or directly from tests.
 */
import { ageAt, SPEEDS, type SpeedName } from "../core/clock";
import { EDU_NAMES, NEED_NAMES, NONE, OCCUPATIONS, TRAIT_COUNT, TRAIT_NAMES } from "../core/citizens";
import { worldHash } from "../core/hash";
import { age, fullName } from "../core/helpers";
import { loadWorld, saveWorld, type SaveData } from "../core/save";
import type { World } from "../core/state";
import { applyProvidence } from "../core/systems/providence";
import { createWorld, defaultConfig, step } from "../core/world";
import type { CitizenView, CityView, Command, DetailView, OverviewView, PersonRef, Reply, TreeNode, ViewRequest } from "./protocol";

/** Cap on ticks per pump at "very fast", so the worker still answers messages. */
const MAX_TICKS_PER_PUMP = 12;
const PUBLISH_EVERY_MS = 200;

export interface Storage {
  put(key: string, value: SaveData): Promise<void>;
  get(key: string): Promise<SaveData | undefined>;
}

export class Engine {
  world: World;
  speed: SpeedName = "paused";
  private views: ViewRequest[] = [];
  private followed: number | null = null;
  private carry = 0;
  private lastEventSent = 0;
  private lastPublish = -Infinity;

  constructor(
    private send: (r: Reply) => void,
    seed = 1,
    private storage?: Storage,
    private now: () => number = () => 0,
  ) {
    this.world = createWorld(defaultConfig(seed));
    this.lastEventSent = this.world.events.events.length;
  }

  handle(cmd: Command): void {
    switch (cmd.type) {
      case "new_world": {
        const cfg = defaultConfig(cmd.seed);
        if (cmd.sandbox) cfg.sandbox = true;
        this.world = createWorld(cfg);
        this.lastEventSent = this.world.events.events.length;
        this.followed = null;
        this.publish(true);
        break;
      }
      case "set_speed":
        this.speed = cmd.speed;
        this.publish(true);
        break;
      case "step":
        for (let i = 0; i < cmd.ticks; i++) step(this.world);
        this.publish(true);
        break;
      case "views":
        this.views = cmd.views;
        this.publish(true);
        break;
      case "follow":
        this.followed = cmd.id;
        this.publish(true);
        break;
      case "providence": {
        const r = applyProvidence(this.world, cmd.cityId, cmd.kind);
        if (!r.ok) this.send({ type: "notice", text: `Providence refused: ${r.reason}.` });
        this.publish(true);
        break;
      }
      case "save":
        if (!this.storage) {
          this.send({ type: "notice", text: "Saving is not available here." });
          break;
        }
        void this.storage.put("slot1", saveWorld(this.world)).then(
          () => this.send({ type: "notice", text: `Saved at ${this.yearLabel()}.` }),
          (e: unknown) => this.send({ type: "notice", text: `Save failed: ${String(e)}` }),
        );
        break;
      case "load":
        if (!this.storage) break;
        void this.storage.get("slot1").then((s) => {
          if (!s) {
            this.send({ type: "notice", text: "No saved world yet." });
            return;
          }
          this.world = loadWorld(s);
          this.lastEventSent = this.world.events.events.length;
          this.send({ type: "notice", text: `Loaded the world saved at ${this.yearLabel()}.` });
          this.publish(true);
        });
        break;
      case "hash":
        this.send({ type: "hash", tick: this.world.tick, hash: worldHash(this.world) });
        break;
    }
  }

  private yearLabel(): string {
    return `year ${Math.floor(this.world.tick / 12)}`;
  }

  /** Called on a timer. Advances by real elapsed time at the current speed. */
  pump(elapsedSeconds: number): void {
    const rate = SPEEDS[this.speed];
    if (rate === 0) return;
    let n: number;
    if (rate === Infinity) n = MAX_TICKS_PER_PUMP;
    else {
      this.carry += rate * elapsedSeconds;
      n = Math.min(Math.floor(this.carry), MAX_TICKS_PER_PUMP);
      this.carry -= n;
    }
    for (let i = 0; i < n; i++) step(this.world);
    if (n > 0) this.publish(false);
  }

  private publish(force: boolean): void {
    const t = this.now();
    if (!force && t - this.lastPublish < PUBLISH_EVERY_MS) return;
    this.lastPublish = t;
    this.send({ type: "overview", view: this.overview() });
    if (this.views.length > 0) this.send({ type: "details", views: this.views.map((v) => this.detail(v)) });
    const all = this.world.events.since(this.lastEventSent);
    this.lastEventSent = this.world.events.events.length;
    const f = this.followed;
    const fresh = all.filter((e) => e.significance >= 0.5 || (f !== null && e.citizenIds.includes(f)));
    if (fresh.length > 0) this.send({ type: "events", events: fresh.slice(-60) });
  }

  overview(): OverviewView {
    const w = this.world;
    const pops = w.cities.map(() => 0);
    for (let id = 0; id < w.citizens.count; id++) if (w.citizens.alive[id]) pops[w.citizens.cityId[id] as number]!++;
    return {
      kind: "overview",
      tick: w.tick,
      seed: w.config.seed,
      speed: this.speed,
      influence: w.influence,
      sandbox: !!w.config.sandbox,
      followed: this.followed === null ? null : { id: this.followed, name: fullName(w, this.followed) },
      cities: w.cities.map((city, i) => {
        const hist = w.stats[i] ?? [];
        return {
          name: city.config.name,
          preset: city.config.preset,
          population: pops[i] as number,
          latest: hist.at(-1) ?? null,
          history: hist.map((s) => ({ year: s.year, population: s.population, literacy: s.literacy, wellbeing: s.wellbeing, foodSecurity: s.foodSecurity })),
          foodPrice: city.foodPriceCents,
          conditions: city.modifiers.map((m) => ({ kind: m.kind, monthsLeft: m.untilTick - w.tick })),
          weather: city.weather,
        };
      }),
    };
  }

  detail(v: ViewRequest): DetailView | null {
    switch (v.kind) {
      case "none":
        return null;
      case "city":
        return this.cityView(v.cityId);
      case "citizen":
        return this.citizenView(v.id);
      case "tree":
        return this.treeView(v.id);
      case "why": {
        const e = this.world.events.get(v.eventId);
        return e ? { kind: "why", event: e, chain: this.world.events.why(v.eventId, 4), people: e.citizenIds.map((id) => this.ref(id)) } : null;
      }
      case "search":
        return { kind: "search", results: this.search(v.query, v.cityId) };
    }
  }

  private ref(id: number): PersonRef {
    const w = this.world;
    const c = w.citizens;
    const cold = c.cold[id];
    return { id, name: fullName(w, id), alive: c.alive[id] === 1, age: ageAt(c.birthTick[id] as number, cold?.deathTick ?? w.tick) };
  }

  cityView(cityId: number): CityView {
    const w = this.world;
    const c = w.citizens;
    const city = w.cities[cityId]!;
    const v: CityView = {
      kind: "city",
      cityId,
      ids: [],
      household: [],
      district: [],
      occupation: [],
      age: [],
      education: [],
      inSchool: [],
      mood: [],
      housed: [],
      jobSlots: city.jobSlots,
      jobFilled: city.jobSlots.map(() => 0),
      housing: Math.floor(city.housingStock),
      households: 0,
      treasury: Math.floor(city.treasuryCents / 100),
      foodStock: Math.floor(city.foodStock),
      notable: [],
    };
    let oldest = -1, richest = -1, mostKids = -1, kidsMax = 0;
    for (let id = 0; id < c.count; id++) {
      if (!c.alive[id] || c.cityId[id] !== cityId) continue;
      const h = c.householdId[id] as number;
      v.ids.push(id);
      v.household.push(h);
      v.district.push(h === NONE ? 0 : (w.households[h]?.district ?? 0));
      v.occupation.push(c.occupation[id] as number);
      v.age.push(age(w, id));
      v.education.push(c.education[id] as number);
      v.inSchool.push(c.inSchool[id] as number);
      v.mood.push(Math.round((c.mood[id] as number) * 100) / 100);
      v.housed.push(h !== NONE && w.households[h]?.housed ? 1 : 0);
      const o = c.occupation[id] as number;
      if (o >= 0) v.jobFilled[o]!++;
      if (oldest < 0 || c.birthTick[id]! < c.birthTick[oldest]!) oldest = id;
      if (richest < 0 || c.wealthCents[id]! > c.wealthCents[richest]!) richest = id;
      const k = c.cold[id]?.children.length ?? 0;
      if (k > kidsMax) {
        kidsMax = k;
        mostKids = id;
      }
    }
    v.households = w.households.filter((hh) => hh.cityId === cityId && hh.members.length > 0).length;
    if (oldest >= 0) v.notable.push({ id: oldest, name: fullName(w, oldest), note: `oldest, aged ${age(w, oldest)}` });
    if (richest >= 0) v.notable.push({ id: richest, name: fullName(w, richest), note: `wealthiest, ${Math.floor(c.wealthCents[richest]! / 100)} coins` });
    if (mostKids >= 0) v.notable.push({ id: mostKids, name: fullName(w, mostKids), note: `${kidsMax} children` });
    return v;
  }

  citizenView(id: number): CitizenView | null {
    const w = this.world;
    const c = w.citizens;
    const cold = c.cold[id];
    if (!cold || id >= c.count) return null;
    const o = c.occupation[id] as number;
    const partner = c.partnerId[id] as number;
    const mother = c.motherId[id] as number;
    const father = c.fatherId[id] as number;
    const h = c.householdId[id] as number;
    const alive = c.alive[id] === 1;
    return {
      kind: "citizen",
      id,
      name: fullName(w, id),
      alive,
      age: ageAt(c.birthTick[id] as number, cold.deathTick ?? w.tick),
      sex: c.sex[id] ? "male" : "female",
      orientation: ["attracted to the other sex", "attracted to the same sex", "attracted to both sexes"][cold.orientation] ?? "",
      city: w.cities[c.cityId[id] as number]!.config.name,
      cityId: c.cityId[id] as number,
      occupation: o >= 0 ? (OCCUPATIONS[o] as string) : o === -2 ? "retired" : c.inSchool[id] ? "student" : ageAt(c.birthTick[id] as number, w.tick) < 14 ? "child" : "unemployed",
      education: EDU_NAMES[c.education[id] as number] ?? "",
      inSchool: c.inSchool[id] === 1,
      wealth: Math.floor(c.wealthCents[id]! / 100),
      health: c.health[id] as number,
      mood: c.mood[id] as number,
      aptitude: c.aptitude[id] as number,
      traits: TRAIT_NAMES.map((name, t) => ({ name, value: c.traits[id * TRAIT_COUNT + t] as number })),
      needs: NEED_NAMES.map((name, n) => ({ name, value: c.need(id, n) })),
      memories: cold.memories.map((m) => ({ tag: m.tag, strength: m.strength })),
      partner: partner === NONE ? null : this.ref(partner),
      mother: mother === NONE ? null : this.ref(mother),
      father: father === NONE ? null : this.ref(father),
      children: cold.children.map((k) => this.ref(k)),
      household: alive && h !== NONE ? (w.households[h]?.members ?? []).filter((m) => m !== id).map((m) => this.ref(m)) : [],
      history: cold.history.map((e) => w.events.get(e)).filter((e) => e !== undefined).slice(-80),
      causeOfDeath: cold.causeOfDeath ?? null,
      followed: this.followed === id,
    };
  }

  treeView(rootId: number): DetailView {
    const w = this.world;
    const c = w.citizens;
    const nodes = new Map<number, TreeNode>();
    const add = (id: number, gen: number) => {
      if (id === NONE || nodes.has(id) || id >= c.count) return;
      const cold = c.cold[id];
      const parents = [c.motherId[id] as number, c.fatherId[id] as number].filter((p) => p !== NONE);
      nodes.set(id, {
        id,
        name: fullName(w, id),
        alive: c.alive[id] === 1,
        born: Math.floor((c.birthTick[id] as number) / 12),
        died: cold?.deathTick !== undefined ? Math.floor(cold.deathTick / 12) : null,
        gen,
        parents,
      });
    };
    add(rootId, 0);
    for (const p of [c.motherId[rootId] as number, c.fatherId[rootId] as number]) {
      if (p === NONE) continue;
      add(p, -1);
      add(c.motherId[p] as number, -2);
      add(c.fatherId[p] as number, -2);
      // siblings of the root
      for (const s of c.cold[p]?.children ?? []) add(s, 0);
    }
    const partner = c.partnerId[rootId] as number;
    if (partner !== NONE) add(partner, 0);
    for (const k of c.cold[rootId]?.children ?? []) {
      add(k, 1);
      for (const parent of [c.motherId[k] as number, c.fatherId[k] as number]) add(parent, 0);
      for (const g of c.cold[k]?.children ?? []) add(g, 2);
    }
    return { kind: "tree", rootId, nodes: [...nodes.values()] };
  }

  search(query: string, cityId: number): PersonRef[] {
    const w = this.world;
    const c = w.citizens;
    const q = query.trim().toLowerCase();
    const out: PersonRef[] = [];
    if (q.length < 2) return out;
    for (let id = c.count - 1; id >= 0 && out.length < 40; id--) {
      if (cityId >= 0 && c.cityId[id] !== cityId) continue;
      if (q && !fullName(w, id).toLowerCase().includes(q)) continue;
      if (!q && !c.alive[id]) continue;
      out.push(this.ref(id));
    }
    return out;
  }
}
