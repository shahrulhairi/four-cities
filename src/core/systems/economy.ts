/**
 * Jobs, food, housing and money for one city, every month.
 *
 * Money is conserved: it only moves between citizens and the city treasury.
 * Spending on food pays farmers, rent pays builders, spending on goods pays
 * traders and labourers, and a tax on wages pays teachers and healers.
 */
import { Edu, Need, NONE, Occ, OCC_COUNT, OCCUPATIONS, Trait } from "../citizens";
import { choiceCauses, choose, type Option } from "../decide";
import { clamp, clamp01 } from "../detmath";
import { ADULT_AGE, addMemory, age, fullName, logEvent, memoryStrength, type TickIndex } from "../helpers";
import type { CityState, Household, World } from "../state";
import { temperature } from "./life";

const TAX_RATE = 0.15;
const RENT_CENTS = 40;
/** Esteem each occupation brings, 0..1. */
const STATUS = [0.35, 0.4, 0.7, 0.8, 0.6, 0.25];
/** Occupations that need secondary schooling. */
const NEEDS_SECONDARY = [false, false, true, true, false, false];

export interface EconomyScratch {
  /** Smoothed average monthly wage per occupation, per city (cents). */
  wages: number[][];
}

export function newScratch(cities: number): EconomyScratch {
  return { wages: Array.from({ length: cities }, () => [300, 200, 250, 300, 250, 150]) };
}

function harvestModifier(city: CityState, tick: number): { mult: number; eventId?: number } {
  let mult = city.weather;
  let eventId: number | undefined = city.weatherEventId >= 0 ? city.weatherEventId : undefined;
  for (const m of city.modifiers) {
    if (m.untilTick < tick) continue;
    if (m.kind === "harvest") {
      mult *= 1.45;
      eventId = m.eventId;
    }
    if (m.kind === "drought") {
      mult *= 0.4;
      eventId = m.eventId;
    }
  }
  return eventId === undefined ? { mult } : { mult, eventId };
}

export function farmerOutput(w: World, id: number, city: CityState): number {
  const fert = city.config.geography.fertility;
  return (2.0 + 2.2 * fert) * (0.8 + 0.4 * w.citizens.aptitude[id]!);
}

function computeSlots(w: World, city: CityState, ids: number[]): number[] {
  const c = w.citizens;
  const pop = ids.length;
  let schoolAge = 0;
  for (const id of ids) {
    const a = age(w, id);
    if (a >= 6 && a <= 15) schoolAge++;
  }
  const g = city.config.geography;
  const perFarmer = (2.0 + 2.2 * g.fertility) * harvestModifier(city, w.tick).mult;
  const homesNeeded = Math.max(0, w.households.filter((h) => h.cityId === city.id && h.members.length > 0).length - city.housingStock);
  const slots = new Array<number>(OCC_COUNT).fill(0);
  // Fewer farmers are needed when the granaries are already full.
  const stockFactor = clamp(1.5 - city.foodStock / Math.max(1, pop * 8), 0.6, 1.3);
  slots[Occ.Farmer] = Math.ceil(((pop * 1.05) / Math.max(1.2, perFarmer)) * stockFactor) + 2;
  slots[Occ.Builder] = Math.max(2, Math.ceil(pop / 70 + homesNeeded / 6));
  slots[Occ.Teacher] = Math.max(1, Math.ceil(schoolAge / 25));
  slots[Occ.Healer] = Math.max(1, Math.ceil(pop / 120));
  // A food surplus frees people for other work: fertile land supports more trade and crafts.
  slots[Occ.Trader] = Math.max(1, Math.ceil((pop / 45) * (0.5 + city.config.culture.ambition) * (0.6 + 0.8 * g.fertility)));
  slots[Occ.Labourer] = Math.max(2, Math.ceil(pop * (0.04 * (g.ore + g.timber) + 0.05 * g.fertility)));
  void c;
  return slots;
}

/** Job market: slots, layoffs and job choices. */
export function jobSystem(w: World, idx: TickIndex, scratch: EconomyScratch): void {
  const c = w.citizens;
  const rng = w.rng.get("jobs");
  w.cities.forEach((city, cityId) => {
    const ids = idx.byCity[cityId] as number[];
    city.jobSlots = computeSlots(w, city, ids);
    const employed: number[][] = Array.from({ length: OCC_COUNT }, () => []);
    for (const id of ids) {
      const o = c.occupation[id] as number;
      if (o >= 0) employed[o]!.push(id);
    }
    // Layoffs where there are more workers than work, least skilled first.
    for (let o = 0; o < OCC_COUNT; o++) {
      const list = employed[o] as number[];
      const excess = list.length - (city.jobSlots[o] as number);
      if (excess <= 1) continue; // small slack is tolerated
      list.sort((a, b) => c.aptitude[a]! - c.aptitude[b]! || a - b);
      for (let k = 0; k < excess - 1; k++) {
        const id = list.shift() as number;
        c.occupation[id] = Occ.None;
        const drought = city.modifiers.find((m) => m.kind === "drought" && m.untilTick >= w.tick);
        const causes: { fact: string; weight: number; eventId?: number }[] = [
          { fact: `${city.config.name} needed fewer ${OCCUPATIONS[o]}s`, weight: 0.7 },
          { fact: `skill ${c.aptitude[id]!.toFixed(2)}, among the lowest`, weight: 0.3 },
        ];
        if (drought && o === Occ.Farmer) causes.unshift({ eventId: drought.eventId, fact: "drought", weight: 0.5 });
        const ev = logEvent(w, "job_lost", cityId, [id], `${fullName(w, id)} lost work as a ${OCCUPATIONS[o]}.`, causes, 0.02);
        addMemory(w, id, "job_lost", 0.8, ev);
      }
    }
    const open = city.jobSlots.map((s, o) => s - (employed[o] as number[]).length);
    // Job seekers: unemployed adults every month; workers reconsider about once a year.
    for (const id of ids) {
      const a = age(w, id);
      if (a < 14 || c.inSchool[id] || c.occupation[id] === Occ.Retired) continue;
      const current = c.occupation[id] as number;
      if (current >= 0) {
        if ((id + w.tick) % 12 !== 0) continue;
        const restless = 0.08 + 0.15 * c.trait(id, Trait.Openness) + 0.15 * c.trait(id, Trait.Ambition);
        if (!rng.chance(restless)) continue;
      }
      const financial = c.need(id, Need.Financial);
      const esteem = c.need(id, Need.Esteem);
      const jobLost = memoryStrength(w, id, "job_lost");
      const opts: Option<number>[] = [];
      for (let o = 0; o < OCC_COUNT; o++) {
        if (o === current) continue;
        if ((open[o] as number) <= 0) continue;
        if (NEEDS_SECONDARY[o] && c.education[id] !== Edu.Secondary) continue;
        const wage = scratch.wages[cityId]![o]! / Math.max(1, city.foodPriceCents);
        const f: { label: string; value: number }[] = [
          { label: `pay about ${wage.toFixed(1)} meals a month`, value: 0.12 * wage * (1.4 - financial) },
          { label: `standing of a ${OCCUPATIONS[o]}`, value: 0.6 * (STATUS[o] as number) * (1.2 - esteem) },
        ];
        if (o === Occ.Farmer) f.push({ label: "steady, practical work", value: 0.3 * c.trait(id, Trait.Conscientiousness) + 0.3 * jobLost });
        if (o === Occ.Builder) f.push({ label: "hands-on work", value: 0.25 * c.trait(id, Trait.Conscientiousness) });
        if (o === Occ.Teacher) f.push({ label: "curious and caring", value: 0.3 * (c.trait(id, Trait.Openness) + c.trait(id, Trait.Agreeableness)) });
        if (o === Occ.Healer) f.push({ label: "caring and capable", value: 0.3 * c.trait(id, Trait.Agreeableness) + 0.3 * c.aptitude[id]! });
        if (o === Occ.Trader)
          f.push({ label: "ambitious, takes risks", value: 0.3 * (c.trait(id, Trait.Ambition) + c.trait(id, Trait.RiskAppetite)) - 0.4 * jobLost });
        const mum = c.motherId[id] as number, dad = c.fatherId[id] as number;
        if ((mum !== NONE && c.occupation[mum] === o) || (dad !== NONE && c.occupation[dad] === o))
          f.push({ label: `a parent is a ${OCCUPATIONS[o]}`, value: 0.2 });
        opts.push({ value: o, label: `work as a ${OCCUPATIONS[o]}`, factors: f });
      }
      if (opts.length === 0) continue;
      opts.push({
        value: current,
        label: current >= 0 ? `stay a ${OCCUPATIONS[current]}` : "keep looking",
        factors: current >= 0 ? [{ label: "settled in current work", value: 0.55 }] : [{ label: "waiting for something better", value: -0.2 }],
      });
      const ch = choose(rng, opts, temperature(w, id));
      const o = ch.chosen.value;
      if (o === current || o < 0) continue;
      if (current >= 0) open[current]!++;
      open[o]!--;
      c.occupation[id] = o;
      logEvent(w, "job", cityId, [id], `${fullName(w, id)} became a ${OCCUPATIONS[o]}.`, choiceCauses(ch), 0.02);
    }
  });
}

/** Production, spending, wages, taxes, public relief and housing. */
export function marketSystem(w: World, idx: TickIndex, scratch: EconomyScratch): void {
  const c = w.citizens;
  w.cities.forEach((city, cityId) => {
    const ids = idx.byCity[cityId] as number[];
    const pop = ids.length;
    if (pop === 0) return;
    const workers: number[][] = Array.from({ length: OCC_COUNT }, () => []);
    for (const id of ids) {
      const o = c.occupation[id] as number;
      if (o >= 0) workers[o]!.push(id);
    }

    // 1. Harvest.
    const mod = harvestModifier(city, w.tick);
    let harvest = 0;
    for (const id of workers[Occ.Farmer] as number[]) harvest += farmerOutput(w, id, city) * mod.mult;
    city.lastHarvest = harvest;
    city.foodStock = city.foodStock * 0.97 + harvest;

    // 2. Price follows scarcity.
    const target = pop * 3;
    city.foodPriceCents = Math.round(clamp(100 * Math.sqrt(target / Math.max(city.foodStock, pop * 0.3)), 40, 500));
    const price = city.foodPriceCents;

    // 3. Households buy food, pay rent, spend on goods.
    let foodRevenue = 0, rentRevenue = 0, goodsRevenue = 0;
    const homes: Household[] = [];
    for (const h of w.households) if (h.cityId === cityId && h.members.length > 0) homes.push(h);
    for (const h of homes) {
      const members = h.members;
      const adults = members.filter((m) => age(w, m) >= ADULT_AGE);
      const payers = adults.length > 0 ? adults : members;
      let pool = 0;
      for (const p of payers) pool += Math.max(0, c.wealthCents[p]!);
      let affordable = Math.min(members.length, Math.floor(pool / price), Math.floor(city.foodStock));
      let spent = affordable * price;
      // Public relief: the treasury buys food for those who cannot.
      let relief = 0;
      const short = Math.min(members.length - affordable, Math.floor(city.foodStock) - affordable);
      if (short > 0) {
        relief = Math.min(short, Math.floor(city.treasuryCents / price));
        city.treasuryCents -= relief * price;
        foodRevenue += relief * price;
      }
      const fed = affordable + relief;
      city.foodStock -= fed;
      // Children eat first.
      const order = [...members].sort((a, b) => age(w, a) - age(w, b));
      order.forEach((m, i) => {
        if (i < fed) {
          c.setNeed(m, Need.Food, c.need(m, Need.Food) + 0.3);
          c.hungerMonths[m] = 0;
        } else {
          c.setNeed(m, Need.Food, c.need(m, Need.Food) - 0.25);
          c.hungerMonths[m] = Math.min(255, (c.hungerMonths[m] as number) + 1);
          if ((c.hungerMonths[m] as number) === 2) addMemory(w, m, "hunger", 0.8);
        }
      });
      if (h.housed) spent += RENT_CENTS;
      spent = Math.max(0, Math.min(spent, pool));
      // Pay in proportion to wealth; nobody goes below zero.
      if (pool > 0 && spent > 0) {
        let left = spent;
        for (const p of payers) {
          const share = Math.min(Math.max(0, c.wealthCents[p]!), Math.floor((spent * Math.max(0, c.wealthCents[p]!)) / pool));
          c.wealthCents[p]! -= share;
          left -= share;
        }
        for (const p of payers) {
          if (left <= 0) break;
          const extra = Math.min(left, Math.max(0, c.wealthCents[p]!));
          c.wealthCents[p]! -= extra;
          left -= extra;
        }
      }
      const rentPaid = h.housed ? Math.min(RENT_CENTS, spent) : 0;
      rentRevenue += rentPaid;
      foodRevenue += spent - rentPaid;
      // Goods: people with savings beyond a year spend a little.
      for (const p of adults) {
        const excess = c.wealthCents[p]! - 12 * price;
        if (excess > 0) {
          const g = Math.floor(excess * 0.04);
          c.wealthCents[p]! -= g;
          goodsRevenue += g;
        }
      }
    }

    // 4. Wages.
    const paid = new Array<number>(OCC_COUNT).fill(0);
    const pay = (id: number, cents: number, o: number) => {
      const tax = Math.floor(cents * TAX_RATE);
      c.wealthCents[id]! += cents - tax;
      city.treasuryCents += tax;
      paid[o]! += cents;
    };
    const splitBy = (list: number[], total: number, o: number, weight: (id: number) => number) => {
      if (list.length === 0) {
        city.treasuryCents += total;
        return;
      }
      const ws = list.map(weight);
      const sum = ws.reduce((a, b) => a + b, 0);
      let left = total;
      list.forEach((id, i) => {
        const share = i === list.length - 1 ? left : Math.floor((total * (ws[i] as number)) / sum);
        left -= share;
        pay(id, share, o);
      });
    };
    splitBy(workers[Occ.Farmer] as number[], foodRevenue, Occ.Farmer, (id) => farmerOutput(w, id, city));
    splitBy(workers[Occ.Builder] as number[], rentRevenue, Occ.Builder, () => 1);
    const traders = workers[Occ.Trader] as number[], labourers = workers[Occ.Labourer] as number[];
    const traderShare = traders.length === 0 ? 0 : labourers.length === 0 ? goodsRevenue : Math.floor(goodsRevenue * 0.5);
    splitBy(traders, traderShare, Occ.Trader, (id) => 0.5 + c.trait(id, Trait.Ambition));
    splitBy(labourers, goodsRevenue - traderShare, Occ.Labourer, () => 1);
    // Public salaries from the treasury.
    const publicStaff = [...(workers[Occ.Teacher] as number[]), ...(workers[Occ.Healer] as number[])];
    if (publicStaff.length > 0) {
      const salary = Math.min(Math.floor(price * 2.5), Math.floor(city.treasuryCents / publicStaff.length));
      for (const id of publicStaff) {
        city.treasuryCents -= salary;
        c.wealthCents[id]! += salary;
        paid[c.occupation[id] as number]! += salary;
      }
    }
    for (let o = 0; o < OCC_COUNT; o++) {
      const n = (workers[o] as number[]).length;
      if (n > 0) scratch.wages[cityId]![o] = 0.8 * scratch.wages[cityId]![o]! + 0.2 * ((paid[o] as number) / n);
    }

    // 5. Housing: builders add homes, old homes wear out; the earliest households keep theirs.
    const timber = city.config.geography.timber;
    city.housingStock = city.housingStock * 0.999 + (workers[Occ.Builder] as number[]).length * 0.03 * (0.6 + 0.8 * timber);
    let homesLeft = Math.floor(city.housingStock);
    for (const h of homes) {
      h.housed = homesLeft > 0;
      if (h.housed) homesLeft--;
    }
  });
}

/** Vacant homes per city, used by leaving-home decisions. */
export function vacancies(w: World): number[] {
  return w.cities.map((city) => {
    let housed = 0;
    for (const h of w.households) if (h.cityId === city.id && h.members.length > 0 && h.housed) housed++;
    return Math.max(0, Math.floor(city.housingStock) - housed);
  });
}

/** Yearly: sort households into districts by wealth, for the map. */
export function districtSystem(w: World): void {
  const c = w.citizens;
  w.cities.forEach((city) => {
    const homes = w.households.filter((h) => h.cityId === city.id && h.members.length > 0);
    const wealth = (h: Household) => h.members.reduce((s, m) => s + c.wealthCents[m]!, 0) / h.members.length;
    homes.sort((a, b) => wealth(a) - wealth(b) || a.id - b.id);
    homes.forEach((h, i) => (h.district = Math.min(5, Math.floor((i / homes.length) * 6))));
  });
}

export { clamp01 };
