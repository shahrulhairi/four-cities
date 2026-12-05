/**
 * Balance runner: many seeds, reports outcomes per city and alarms.
 * Usage: npm run batch -- [seeds] [years]
 */
import { TICKS_PER_YEAR } from "../core/clock";
import { createWorld, defaultConfig, runTicks } from "../core/world";

const seeds = Number(process.argv[2] ?? 10);
const years = Number(process.argv[3] ?? 100);
const rankings = new Map<string, number>();
const alarms: string[] = [];
for (let seed = 1; seed <= seeds; seed++) {
  const w = createWorld(defaultConfig(seed));
  runTicks(w, years * TICKS_PER_YEAR);
  const finals = w.cities.map((c, i) => ({ name: c.config.name, s: w.stats[i]!.at(-1)! }));
  const order = [...finals].sort((a, b) => b.s.population - a.s.population).map((f) => f.name[0]).join("");
  rankings.set(order, (rankings.get(order) ?? 0) + 1);
  const famines = w.events.events.filter((e) => e.kind === "famine").length;
  console.log(
    `seed ${String(seed).padStart(3)} ${order} ` +
      finals.map((f) => `${f.name.slice(0, 6)} ${String(f.s.population).padStart(5)} lit ${(f.s.literacy * 100).toFixed(0)}% w ${f.s.averageWealth.toFixed(0)}`).join(" | ") +
      ` famines ${famines}`,
  );
  for (const f of finals) {
    if (f.s.population === 0) alarms.push(`seed ${seed}: ${f.name} died out`);
    if (f.s.population > 6000) alarms.push(`seed ${seed}: ${f.name} exploded (${f.s.population})`);
  }
}
console.log(`distinct population rankings: ${rankings.size} of ${seeds} seeds`, Object.fromEntries(rankings));
console.log(alarms.length ? alarms.join("\n") : "no alarms");
