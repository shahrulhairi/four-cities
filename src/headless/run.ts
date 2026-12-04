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
world.cities.forEach((city, i) => {
  const last = world.stats[i]?.at(-1);
  console.log(`  ${city.config.name.padEnd(12)} pop ${String(last?.population ?? 0).padStart(5)}  avg age ${(last?.averageAge ?? 0).toFixed(1)}`);
});
console.log(`events ${world.events.events.length}, citizens ever ${world.citizens.count}, alive ${world.citizens.livingCount()}`);
console.log(`world hash ${worldHash(world)}`);
