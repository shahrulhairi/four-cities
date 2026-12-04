/**
 * The simulation host. Pure logic with no worker or DOM APIs, so it can be
 * driven from a Web Worker in the browser or directly from tests.
 */
import { ageAt, SPEEDS, type SpeedName } from "../core/clock";
import { TRAIT_COUNT } from "../core/citizens";
import { worldHash } from "../core/hash";
import { createWorld, defaultConfig, step, type World } from "../core/world";
import type { CitizenView, Command, OverviewView, Reply, ViewRequest } from "./protocol";

/** Cap on ticks per frame at "very fast", so the worker still answers messages. */
const MAX_TICKS_PER_PUMP = 24;

export class Engine {
  world: World;
  speed: SpeedName = "paused";
  private view: ViewRequest = { kind: "overview" };
  private carry = 0;
  private lastEventSent = 0;

  constructor(private send: (r: Reply) => void, seed = 1) {
    this.world = createWorld(defaultConfig(seed));
  }

  handle(cmd: Command): void {
    switch (cmd.type) {
      case "new_world":
        this.world = createWorld(defaultConfig(cmd.seed));
        this.lastEventSent = 0;
        this.send({ type: "ready", tick: 0 });
        break;
      case "set_speed":
        this.speed = cmd.speed;
        break;
      case "step":
        for (let i = 0; i < cmd.ticks; i++) step(this.world);
        this.publish();
        break;
      case "subscribe":
        this.view = cmd.view;
        this.publish();
        break;
      case "hash":
        this.send({ type: "hash", tick: this.world.tick, hash: worldHash(this.world) });
        break;
    }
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
    if (n > 0) this.publish();
  }

  private publish(): void {
    this.send({ type: "view", view: this.buildView() });
    const fresh = this.world.events.since(this.lastEventSent).filter((e) => e.significance >= 0.5);
    this.lastEventSent = this.world.events.events.length;
    if (fresh.length > 0) this.send({ type: "events", events: fresh });
  }

  buildView(): OverviewView | CitizenView {
    const w = this.world;
    if (this.view.kind === "citizen") {
      const id = this.view.id;
      const c = w.citizens;
      const cold = c.cold[id];
      return {
        kind: "citizen",
        id,
        name: `${cold?.givenName ?? "?"} ${cold?.familyName ?? ""}`,
        alive: c.alive[id] === 1,
        age: ageAt(c.birthTick[id] as number, cold?.deathTick ?? w.tick),
        cityId: c.cityId[id] as number,
        traits: Array.from(c.traits.subarray(id * TRAIT_COUNT, (id + 1) * TRAIT_COUNT)),
        history: (cold?.history ?? []).map((e) => w.events.get(e)).filter((e) => e !== undefined),
      };
    }
    return {
      kind: "overview",
      tick: w.tick,
      cities: w.cities.map((city, i) => ({
        name: city.config.name,
        population: countAlive(w, i),
        history: w.stats[i] ?? [],
      })),
    };
  }
}

function countAlive(w: World, cityId: number): number {
  let n = 0;
  const c = w.citizens;
  for (let id = 0; id < c.count; id++) if (c.alive[id] && c.cityId[id] === cityId) n++;
  return n;
}
