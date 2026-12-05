import { describe, expect, it } from "vitest";
import { TICKS_PER_YEAR } from "../src/core/clock";
import { worldHash } from "../src/core/hash";
import { Rng } from "../src/core/rng";
import { Scheduler } from "../src/core/scheduler";
import { createWorld, defaultConfig, runTicks } from "../src/core/world";
import { Engine } from "../src/worker/engine";
import type { Reply } from "../src/worker/protocol";

describe("Rng", () => {
  it("is reproducible for the same seed and stream", () => {
    const a = new Rng(42, "x");
    const b = new Rng(42, "x");
    for (let i = 0; i < 1000; i++) expect(a.nextU32()).toBe(b.nextU32());
  });

  it("gives different sequences for different streams", () => {
    const a = new Rng(42, "mortality");
    const b = new Rng(42, "genesis");
    expect(a.nextU32()).not.toBe(b.nextU32());
  });

  it("produces roughly uniform floats in [0, 1)", () => {
    const r = new Rng(7);
    let sum = 0;
    for (let i = 0; i < 100_000; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      sum += v;
    }
    expect(sum / 100_000).toBeCloseTo(0.5, 2);
  });

  it("can save and restore its state", () => {
    const r = new Rng(9);
    r.next();
    const s = r.getState();
    const x = r.next();
    r.setState(s);
    expect(r.next()).toBe(x);
  });
});

describe("Scheduler", () => {
  it("returns due items in tick order, ties by insertion order", () => {
    const s = new Scheduler<string>();
    s.schedule(5, "c");
    s.schedule(2, "a");
    s.schedule(5, "d");
    s.schedule(3, "b");
    s.schedule(9, "e");
    expect(s.popDue(5)).toEqual(["a", "b", "c", "d"]);
    expect(s.size).toBe(1);
  });
});

describe("World", () => {
  it("creates four cities with the configured population", () => {
    const w = createWorld(defaultConfig(1));
    expect(w.cities).toHaveLength(4);
    expect(w.citizens.livingCount()).toBe(2000);
  });

  it("is deterministic: same seed gives the same world after 50 years", () => {
    const a = createWorld(defaultConfig(123));
    const b = createWorld(defaultConfig(123));
    runTicks(a, 50 * TICKS_PER_YEAR);
    runTicks(b, 50 * TICKS_PER_YEAR);
    expect(worldHash(a)).toBe(worldHash(b));
    expect(a.events.events.length).toBe(b.events.events.length);
  }, 60_000);

  it("diverges for different seeds", () => {
    const a = createWorld(defaultConfig(1));
    const b = createWorld(defaultConfig(2));
    runTicks(a, 12);
    runTicks(b, 12);
    expect(worldHash(a)).not.toBe(worldHash(b));
  });

  it("records every death with causes and keeps the dead in storage", () => {
    const w = createWorld(defaultConfig(5));
    runTicks(w, 10 * TICKS_PER_YEAR);
    const deaths = w.events.events.filter((e) => e.kind === "death");
    expect(deaths.length).toBeGreaterThan(0);
    for (const d of deaths) {
      expect(d.causes.length).toBeGreaterThan(0);
      const id = d.citizenIds[0] as number;
      expect(w.citizens.alive[id]).toBe(0);
      expect(w.citizens.cold[id]?.causeOfDeath).toBeTruthy();
    }
    // The dead keep their records: nobody is ever removed.
    expect(w.citizens.count).toBe(w.citizens.livingCount() + deaths.length);
  });

  it("records a census every year", () => {
    const w = createWorld(defaultConfig(3));
    runTicks(w, 5 * TICKS_PER_YEAR);
    for (const s of w.stats) expect(s).toHaveLength(5);
  });
});

describe("Engine (worker host)", () => {
  it("steps the world and answers with views and hashes", () => {
    const replies: Reply[] = [];
    const e = new Engine((r) => replies.push(r), 77);
    e.handle({ type: "step", ticks: 24 });
    e.handle({ type: "hash" });
    const view = replies.find((r) => r.type === "overview");
    expect(view?.type === "overview" && view.view.tick).toBe(24);
    const hash = replies.find((r) => r.type === "hash");
    const direct = createWorld(defaultConfig(77));
    runTicks(direct, 24);
    expect(hash?.type === "hash" && hash.hash).toBe(worldHash(direct));
  });
});
