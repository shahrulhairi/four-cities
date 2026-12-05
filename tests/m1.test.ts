import { describe, expect, it } from "vitest";
import { NONE } from "../src/core/citizens";
import { TICKS_PER_YEAR } from "../src/core/clock";
import { choose } from "../src/core/decide";
import { dexp } from "../src/core/detmath";
import { worldHash } from "../src/core/hash";
import { Rng } from "../src/core/rng";
import { loadWorld, saveWorld } from "../src/core/save";
import type { World } from "../src/core/state";
import { applyProvidence } from "../src/core/systems/providence";
import { createWorld, defaultConfig, runTicks } from "../src/core/world";

function totalMoney(w: World): number {
  let m = 0;
  for (let id = 0; id < w.citizens.count; id++) m += w.citizens.wealthCents[id]!;
  for (const c of w.cities) m += c.treasuryCents;
  return m;
}

describe("deterministic maths", () => {
  it("dexp matches Math.exp closely", () => {
    for (const x of [-20, -3.3, -1, -0.1, 0, 0.5, 1, 2.7, 10, 30]) {
      expect(Math.abs(dexp(x) - Math.exp(x)) / Math.exp(x)).toBeLessThan(1e-12);
    }
  });
});

describe("decisions", () => {
  it("usually picks the best option but not always", () => {
    const rng = new Rng(3);
    let best = 0;
    for (let i = 0; i < 2000; i++) {
      const c = choose(rng, [
        { value: "a", label: "a", factors: [{ label: "x", value: 1.0 }] },
        { value: "b", label: "b", factors: [{ label: "x", value: 0.7 }] },
      ], 0.2);
      if (c.chosen.value === "a") best++;
    }
    expect(best).toBeGreaterThan(1400);
    expect(best).toBeLessThan(2000);
  });

  it("records the factors behind a choice", () => {
    const c = choose(new Rng(1), [{ value: 1, label: "only", factors: [{ label: "big", value: 2 }, { label: "small", value: 0.1 }] }], 0.2);
    expect(c.topFactors[0]?.label).toBe("big");
  });
});

describe("Year Zero world", () => {
  const w = createWorld(defaultConfig(11));
  const money0 = totalMoney(w);
  runTicks(w, 30 * TICKS_PER_YEAR);

  it("conserves money: it only moves between citizens and treasuries", () => {
    expect(totalMoney(w)).toBe(money0);
  });

  it("has births with real parents and causes", () => {
    const births = w.events.events.filter((e) => e.kind === "birth");
    expect(births.length).toBeGreaterThan(100);
    for (const b of births.slice(0, 50)) {
      const child = b.citizenIds[0] as number;
      expect(w.citizens.motherId[child]).not.toBe(NONE);
      expect(w.citizens.fatherId[child]).not.toBe(NONE);
      const cause = b.causes[0]?.eventId;
      expect(cause).toBeDefined();
      expect(w.events.get(cause!)?.kind).toBe("child_decision");
    }
  });

  it("gives people jobs, partners and schooling through their own decisions", () => {
    const kinds = new Set(w.events.events.map((e) => e.kind));
    for (const k of ["job", "partnership", "graduation", "retired"]) expect(kinds.has(k as never)).toBe(true);
    const job = w.events.events.find((e) => e.kind === "job");
    expect(job?.causes.length).toBeGreaterThan(0);
  });

  it("keeps every living person in a household", () => {
    for (let id = 0; id < w.citizens.count; id++) {
      if (!w.citizens.alive[id]) continue;
      const h = w.citizens.householdId[id] as number;
      expect(h).not.toBe(NONE);
      expect(w.households[h]?.members).toContain(id);
    }
  });

  it("produces yearly statistics for every city", () => {
    for (const s of w.stats) {
      expect(s).toHaveLength(30);
      expect(s.at(-1)!.population).toBeGreaterThan(0);
    }
  });
});

describe("Providence", () => {
  it("costs Influence, refuses when short, and is cited by its consequences", () => {
    const w = createWorld(defaultConfig(4));
    expect(w.influence).toBe(50);
    const r = applyProvidence(w, 2, "epidemic");
    expect(r.ok).toBe(true);
    expect(w.influence).toBe(0);
    expect(applyProvidence(w, 1, "drought").ok).toBe(false);
    runTicks(w, 9);
    const ev = (r as { eventId: number }).eventId;
    const caused = w.events.events.filter((e) => e.causes.some((c) => c.eventId === ev));
    expect(caused.length).toBeGreaterThan(0);
    expect(caused.every((e) => e.cityId === 2)).toBe(true);
  });

  it("is free in sandbox mode", () => {
    const cfg = defaultConfig(4);
    cfg.sandbox = true;
    const w = createWorld(cfg);
    for (let i = 0; i < 5; i++) expect(applyProvidence(w, 0, "harvest").ok).toBe(true);
  });
});

describe("save and load", () => {
  it("continuing from a save gives exactly the same world", () => {
    const a = createWorld(defaultConfig(21));
    runTicks(a, 10 * TICKS_PER_YEAR);
    const b = loadWorld(structuredClone(saveWorld(a)));
    expect(worldHash(b)).toBe(worldHash(a));
    runTicks(a, 5 * TICKS_PER_YEAR);
    runTicks(b, 5 * TICKS_PER_YEAR);
    expect(worldHash(b)).toBe(worldHash(a));
    expect(b.events.events.length).toBe(a.events.events.length);
  }, 60_000);
});
