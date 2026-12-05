import { describe, expect, it } from "vitest";
import { runTicks } from "../src/core/world";
import { agentAt, HouseBook, newState, planAgents, plotBudget } from "../src/ui/town/agents";
import { buildLayout } from "../src/ui/town/layout";
import { Engine } from "../src/worker/engine";

function cityAfter(years: number, cityId = 0) {
  const e = new Engine(() => {}, 3);
  runTicks(e.world, years * 12);
  return { engine: e, view: e.cityView(cityId) };
}

describe("town view", () => {
  it("keeps existing home plots when the town grows", () => {
    const small = buildLayout(0, "river", [24, 24, 24, 24, 24, 24], 40);
    const big = buildLayout(0, "river", [72, 48, 24, 24, 96, 24], 40);
    for (let d = 0; d < 6; d++) {
      expect(big.districts[d]!.plots.length).toBeGreaterThanOrEqual(small.districts[d]!.plots.length);
      // same plots in the same order, relative to the square
      small.districts[d]!.plots.forEach((p, i) => {
        const q = big.districts[d]!.plots[i]!;
        expect(q.x - big.square.x).toBeCloseTo(p.x - small.square.x, 6);
        expect(q.y - big.square.y).toBeCloseTo(p.y - small.square.y, 6);
      });
    }
  });

  it("keeps each household in the same house from month to month", { timeout: 60_000 }, () => {
    const { engine, view } = cityAfter(5);
    const book = new HouseBook();
    book.sync(view);
    const before = new Map(view.household.map((h) => [h, book.slot(h)]));
    runTicks(engine.world, 1);
    const next = engine.cityView(0);
    book.sync(next);
    let kept = 0, both = 0;
    for (const h of new Set(next.household)) {
      const a = before.get(h), b = book.slot(h);
      if (!a || !b) continue;
      both++;
      if (a.d === b.d && a.slot === b.slot) kept++;
    }
    expect(both).toBeGreaterThan(50);
    expect(kept / both).toBeGreaterThan(0.97);
  });

  it("gives every visible citizen a real route and a place", { timeout: 60_000 }, () => {
    const { view } = cityAfter(8, 1);
    const book = new HouseBook();
    book.sync(view);
    const layout = buildLayout(1, "coast", plotBudget(book.needed), 200);
    const agents = planAgents(view, layout, book, []);
    const under4 = view.age.filter((a) => a < 4).length;
    expect(agents.length).toBe(view.ids.length - under4);
    const s = newState();
    for (const a of agents) {
      expect(Number.isFinite(a.len)).toBe(true);
      for (const t of [0, 7, 21, 33, 50]) {
        agentAt(a, t, s);
        expect(Number.isFinite(s.x) && Number.isFinite(s.y)).toBe(true);
      }
      const i = a.index;
      if (view.occupation[i] === 0) expect(["fieldsA", "fieldsB"]).toContain(a.place);
      if (view.occupation[i] === 2) expect(a.place).toBe("school");
    }
    // the same moment always looks the same
    const a = agents[5]!;
    const p1 = { ...agentAt(a, 12.5, newState()) };
    const p2 = { ...agentAt(a, 12.5, newState()) };
    expect(p1.x).toBe(p2.x);
    expect(p1.doing).toBe(p2.doing);
  });
});
