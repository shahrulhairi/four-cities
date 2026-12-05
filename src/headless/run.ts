/**
 * Headless runner: runs a world with no screen and prints a summary.
 * Usage: npm run sim -- [seed] [years]
 */
import { TICKS_PER_YEAR } from "../core/clock";
import { worldHash } from "../core/hash";
import { createWorld, defaultConfig, runTicks } from "../core/world";

const seed = Number(process.argv[2] ?? 1);
const years = Number(process.argv[3] ?? 100);

const world = createWorld(defaultConfig(seed));
const t0 = performance.now();
runTicks(world, years * TICKS_PER_YEAR);
const ms = performance.now() - t0;

console.log(`seed ${seed}, ${years} years in ${ms.toFixed(0)} ms (${(ms / (years * TICKS_PER_YEAR)).toFixed(2)} ms/tick)`);
const every = Number(process.argv[4] ?? 25);
world.cities.forEach((city, i) => {
  console.log(`  ${city.config.name}`);
  for (const s of world.stats[i] ?? []) {
    if ((s.year + 1) % every !== 0) continue;
    console.log(
      `    y${String(s.year + 1).padStart(3)} pop ${String(s.population).padStart(5)} b ${String(s.births).padStart(3)} d ${String(s.deaths).padStart(3)}` +
        ` age ${s.averageAge.toFixed(1)} emp ${(s.employment * 100).toFixed(0)}% lit ${(s.literacy * 100).toFixed(0)}%` +
        ` wealth ${s.averageWealth.toFixed(0)} food ${s.foodSecurity.toFixed(2)} well ${s.wellbeing.toFixed(2)} hh ${s.households}`,
    );
  }
});
const kinds = new Map<string, number>();
for (const e of world.events.events) kinds.set(e.kind, (kinds.get(e.kind) ?? 0) + 1);
console.log([...kinds].map(([k, v]) => `${k}:${v}`).join(" "));
console.log(`events ${world.events.events.length}, citizens ever ${world.citizens.count}, alive ${world.citizens.livingCount()}`);
console.log(`world hash ${worldHash(world)}`);
