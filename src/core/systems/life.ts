/**
 * The life cycle: school, partnering, children, leaving home, retirement,
 * birth, death and inheritance. Every choice here is a citizen's own
 * decision through the utility system.
 */
import { TICKS_PER_YEAR } from "../clock";
import { Edu, Need, NONE, Occ, Trait, TRAIT_COUNT } from "../citizens";
import type { CultureDials } from "../cities";
import { choiceCauses, choose, type Option } from "../decide";
import { clamp01 } from "../detmath";
import {
  ADULT_AGE,
  addMemory,
  age,
  createHousehold,
  fullName,
  household,
  isCloseKin,
  logEvent,
  memoryStrength,
  moveToHousehold,
  type TickIndex,
} from "../helpers";
import { familyName, givenName } from "../names";
import type { Rng } from "../rng";
import type { CityState, World } from "../state";

// ---------------------------------------------------------------------------
// Personality
// ---------------------------------------------------------------------------

/** The personality a city's culture tends to raise, before individual variation. */
export function cultureTraits(culture: CultureDials): number[] {
  const t = new Array<number>(TRAIT_COUNT).fill(0.5);
  t[Trait.Openness] = 0.5 + (culture.education - 0.5) * 0.4 - (culture.tradition - 0.5) * 0.3;
  t[Trait.Conscientiousness] = 0.5 + (culture.education - 0.5) * 0.3 + (culture.tradition - 0.5) * 0.2;
  t[Trait.Extraversion] = 0.5;
  t[Trait.Agreeableness] = 0.5 + (culture.trust - 0.5) * 0.3;
  t[Trait.Stability] = 0.5 + (culture.trust - 0.5) * 0.2;
  t[Trait.Ambition] = 0.5 + (culture.ambition - 0.5) * 0.5;
  t[Trait.RiskAppetite] = 0.5 + (culture.ambition - 0.5) * 0.3 - (culture.tradition - 0.5) * 0.3;
  return t.map(clamp01);
}

export function randomOrientation(rng: Rng): 0 | 1 | 2 {
  const r = rng.next();
  return r < 0.9 ? 0 : r < 0.94 ? 1 : 2;
}

/** Decision temperature: calm, disciplined people choose more consistently. */
export function temperature(w: World, id: number): number {
  const c = w.citizens;
  return 0.12 + 0.25 * (1 - c.trait(id, Trait.Stability)) + 0.15 * (1 - c.trait(id, Trait.Conscientiousness));
}

/** Monthly living cost for one person, in cents (food + share of rent). */
export function monthlyCost(city: CityState): number {
  return city.foodPriceCents + 20;
}

function city(w: World, id: number): CityState {
  return w.cities[w.citizens.cityId[id] as number] as CityState;
}

function desiredChildren(w: World, a: number, b: number): number {
  const c = w.citizens;
  const fam = city(w, a).config.culture.familySize;
  const agree = (c.trait(a, Trait.Agreeableness) + c.trait(b, Trait.Agreeableness)) / 2;
  return 1 + 4 * fam * (0.6 + 0.4 * agree);
}

function livingChildren(w: World, id: number): number {
  const cold = w.citizens.cold[id];
  if (!cold) return 0;
  let n = 0;
  for (const ch of cold.children) if (w.citizens.alive[ch]) n++;
  return n;
}

// ---------------------------------------------------------------------------
// Schooling (yearly, at the start of the school year)
// ---------------------------------------------------------------------------

export function schoolSystem(w: World, idx: TickIndex): void {
  const c = w.citizens;
  const rng = w.rng.get("school");
  w.cities.forEach((cityState, cityId) => {
    const ids = idx.byCity[cityId] as number[];
    const teachers = ids.filter((id) => c.occupation[id] === Occ.Teacher).length;
    let seats = teachers * 25;
    const culture = cityState.config.culture;

    // Finish last year: graduations and leaving.
    for (const id of ids) {
      if (!c.inSchool[id]) continue;
      const a = age(w, id);
      const pass = 0.45 + 0.35 * c.aptitude[id]! + 0.2 * c.trait(id, Trait.Conscientiousness);
      if (a === 12 && c.education[id] === Edu.None) {
        if (rng.chance(pass)) c.education[id] = Edu.Primary;
        c.inSchool[id] = 0;
      } else if (a === 16 && c.education[id] === Edu.Primary) {
        if (rng.chance(pass - 0.1)) {
          c.education[id] = Edu.Secondary;
          const mum = c.motherId[id] as number, dad = c.fatherId[id] as number;
          const parentsUnschooled = (mum === NONE || c.education[mum] === Edu.None) && (dad === NONE || c.education[dad] === Edu.None);
          const poor = (household(w, id)?.district ?? 5) <= 1;
          const first = parentsUnschooled && poor;
          logEvent(w, "graduation", cityId, [id], first
            ? `${fullName(w, id)}, from one of the poorest homes in ${cityState.config.name}, became the first in the family to finish secondary school.`
            : `${fullName(w, id)} completed secondary school.`, [
            { fact: `aptitude ${c.aptitude[id]!.toFixed(2)}`, weight: 0.6 },
            { fact: `discipline ${c.trait(id, Trait.Conscientiousness).toFixed(2)}`, weight: 0.4 },
            ...(first ? [{ fact: "neither parent went to school", weight: 0 }] : []),
          ], first ? 0.5 : 0.05);
        }
        c.inSchool[id] = 0;
      } else if (a > 16) c.inSchool[id] = 0;
    }

    // Primary: at age 6 the family decides between school and help at home.
    for (const id of ids) {
      const a = age(w, id);
      if (a < 6 || a > 11 || c.education[id] !== Edu.None) continue;
      if (c.inSchool[id]) {
        if (seats > 0) seats--;
        else c.inSchool[id] = 0;
        continue;
      }
      if (a !== 6 || seats <= 0) continue;
      const mum = c.motherId[id] as number, dad = c.fatherId[id] as number;
      const parentsEdu = ((mum !== NONE ? (c.education[mum] as number) : 0) + (dad !== NONE ? (c.education[dad] as number) : 0)) / 4;
      const financial = c.need(id, Need.Financial);
      const opts: Option<boolean>[] = [
        {
          value: true,
          label: "send to school",
          factors: [
            { label: `city values education (${culture.education.toFixed(2)})`, value: 0.7 * culture.education },
            { label: `parents' schooling`, value: 0.4 * parentsEdu },
          ],
        },
        {
          value: false,
          label: "keep at home to help",
          factors: [
            { label: `family money worries (${(1 - financial).toFixed(2)})`, value: 0.5 * (1 - financial) },
            { label: `tradition (${culture.tradition.toFixed(2)})`, value: 0.2 * culture.tradition },
          ],
        },
      ];
      const ch = choose(rng, opts, 0.25);
      if (ch.chosen.value) {
        c.inSchool[id] = 1;
        seats--;
      }
    }
    // Secondary: a family decision, school versus early work.
    for (const id of ids) {
      const a = age(w, id);
      if (a < 12 || a > 15 || c.education[id] !== Edu.Primary) continue;
      if (c.inSchool[id] && seats > 0) {
        seats--;
        continue;
      }
      if (seats <= 0) {
        c.inSchool[id] = 0;
        continue;
      }
      if (c.inSchool[id] === 0 && a > 12) continue; // already left
      const financial = c.need(id, Need.Financial);
      const opts: Option<boolean>[] = [
        {
          value: true,
          label: "stay in school",
          factors: [
            { label: `city values education (${culture.education.toFixed(2)})`, value: 0.6 * culture.education },
            { label: `aptitude ${c.aptitude[id]!.toFixed(2)}`, value: 0.5 * c.aptitude[id]! },
            { label: `curiosity ${c.trait(id, Trait.Openness).toFixed(2)}`, value: 0.3 * c.trait(id, Trait.Openness) },
          ],
        },
        {
          value: false,
          label: "leave school to work",
          factors: [
            { label: `family money worries (${financial.toFixed(2)})`, value: 0.9 * (1 - financial) },
            { label: "baseline", value: 0.2 },
          ],
        },
      ];
      const ch = choose(rng, opts, temperature(w, id));
      c.inSchool[id] = ch.chosen.value ? 1 : 0;
      if (ch.chosen.value) seats--;
    }
  });
}

// ---------------------------------------------------------------------------
// Partnering and separation (yearly)
// ---------------------------------------------------------------------------

function attracted(w: World, a: number, b: number): boolean {
  const c = w.citizens;
  const oa = c.cold[a]?.orientation ?? 0;
  const ob = c.cold[b]?.orientation ?? 0;
  const same = c.sex[a] === c.sex[b];
  const aOk = oa === 2 || (oa === 0 ? !same : same);
  const bOk = ob === 2 || (ob === 0 ? !same : same);
  return aOk && bOk;
}

export function compatibility(w: World, a: number, b: number): number {
  const c = w.citizens;
  let diff = 0;
  for (let t = 0; t < TRAIT_COUNT; t++) diff += Math.abs(c.trait(a, t as Trait) - c.trait(b, t as Trait));
  const traitSim = 1 - diff / TRAIT_COUNT;
  const eduSim = 1 - Math.abs((c.education[a] as number) - (c.education[b] as number)) / 2;
  const ageSim = 1 - Math.min(1, Math.abs(age(w, a) - age(w, b)) / 12);
  const warmth = (c.trait(a, Trait.Agreeableness) + c.trait(b, Trait.Agreeableness)) / 2;
  return clamp01(0.35 * traitSim + 0.15 * eduSim + 0.25 * ageSim + 0.25 * warmth);
}

export function partneringSystem(w: World, idx: TickIndex): void {
  const c = w.citizens;
  const rng = w.rng.get("partnering");
  w.cities.forEach((cityState, cityId) => {
    const singles = (idx.byCity[cityId] as number[]).filter((id) => {
      const a = age(w, id);
      return a >= 18 && a <= 55 && c.partnerId[id] === NONE;
    });
    // Deterministic shuffle so founders do not always go first.
    for (let i = singles.length - 1; i > 0; i--) {
      const j = rng.int(0, i);
      const t = singles[i] as number;
      singles[i] = singles[j] as number;
      singles[j] = t;
    }
    const tradition = cityState.config.culture.tradition;
    for (const id of singles) {
      if (c.partnerId[id] !== NONE || !c.alive[id]) continue;
      const urgency = 1 - c.need(id, Need.Intimacy);
      if (!rng.chance(0.25 + 0.35 * urgency + 0.25 * c.trait(id, Trait.Extraversion))) continue;
      const myAge = age(w, id);
      // People meet a handful of others, not the whole city.
      const met: number[] = [];
      for (let k = 0; k < 8 && met.length < 5; k++) {
        const other = singles[rng.int(0, singles.length - 1)] as number;
        if (other === id || c.partnerId[other] !== NONE || met.includes(other)) continue;
        if (Math.abs(age(w, other) - myAge) > 12) continue;
        if (!attracted(w, id, other) || isCloseKin(w, id, other)) continue;
        met.push(other);
      }
      if (met.length === 0) continue;
      const opts: Option<number>[] = met.map((o) => {
        const compat = compatibility(w, id, o);
        return {
          value: o,
          label: `partner with ${fullName(w, o)}`,
          factors: [
            { label: `compatibility ${compat.toFixed(2)}`, value: 1.2 * compat },
            { label: `longing for intimacy (${(1 - urgency).toFixed(2)})`, value: 0.5 * urgency },
            { label: `${fullName(w, o)}'s means`, value: 0.1 * c.need(o, Need.Financial) },
          ],
        };
      });
      opts.push({
        value: NONE,
        label: "stay single",
        factors: [
          { label: "independence", value: 0.55 + 0.2 * (1 - c.trait(id, Trait.Extraversion)) },
          { label: `city's tradition (${tradition.toFixed(2)})`, value: -0.15 * tradition },
        ],
      });
      const ch = choose(rng, opts, temperature(w, id));
      const other = ch.chosen.value;
      if (other === NONE) continue;
      // The other person decides too.
      const compat = compatibility(w, id, other);
      const theirUrgency = 1 - c.need(other, Need.Intimacy);
      if (!rng.chance(clamp01(0.15 + 0.7 * compat + 0.3 * theirUrgency - 0.2))) continue;
      formPartnership(w, id, other, compat, choiceCauses(ch));
    }
  });
}

function formPartnership(w: World, a: number, b: number, compat: number, causes: { fact: string; weight: number }[]): void {
  const c = w.citizens;
  c.partnerId[a] = b;
  c.partnerId[b] = a;
  const ca = c.cold[a], cb = c.cold[b];
  if (ca) ca.partnerCompat = compat;
  if (cb) cb.partnerCompat = compat;
  const cityId = c.cityId[a] as number;
  const ev = logEvent(w, "partnership", cityId, [a, b], `${fullName(w, a)} and ${fullName(w, b)} became partners.`, causes, 0.08);
  // Set up home together: join whoever already lives independently, else a new household.
  const ha = household(w, a), hb = household(w, b);
  const independent = (h: typeof ha, id: number) => h && !h.members.some((m) => m === c.motherId[id] || m === c.fatherId[id]);
  if (independent(ha, a) && ha) moveToHousehold(w, b, ha);
  else if (independent(hb, b) && hb) moveToHousehold(w, a, hb);
  else createHousehold(w, cityId, [a, b]);
  void ev;
}

export function separationSystem(w: World, idx: TickIndex): void {
  const c = w.citizens;
  const rng = w.rng.get("separation");
  w.cities.forEach((cityState, cityId) => {
    const tradition = cityState.config.culture.tradition;
    for (const id of idx.byCity[cityId] as number[]) {
      const p = c.partnerId[id] as number;
      if (p === NONE || p < id) continue; // each couple once
      const compat = c.cold[id]?.partnerCompat ?? 0.5;
      const stress = 1 - (c.need(id, Need.Financial) + c.need(p, Need.Financial)) / 2;
      const mood = (c.mood[id]! + c.mood[p]!) / 2;
      const chance = Math.max(0, (0.002 + 0.025 * (1 - compat) + 0.015 * stress - 0.01 * mood) * (1 - 0.6 * tradition));
      if (!rng.chance(chance)) continue;
      c.partnerId[id] = NONE;
      c.partnerId[p] = NONE;
      const ev = logEvent(w, "separation", cityId, [id, p], `${fullName(w, id)} and ${fullName(w, p)} separated.`, [
        { fact: `compatibility ${compat.toFixed(2)}`, weight: 0.5 },
        { fact: `money stress ${stress.toFixed(2)}`, weight: 0.3 },
        { fact: `city's tradition ${tradition.toFixed(2)} (higher keeps couples together)`, weight: 0.2 },
      ], 0.06);
      addMemory(w, id, "separated", 0.7, ev);
      addMemory(w, p, "separated", 0.7, ev);
      const leaver = rng.chance(0.5) ? id : p;
      createHousehold(w, cityId, [leaver]);
    }
  });
}

// ---------------------------------------------------------------------------
// Children (yearly decision by couples) and births (scheduled)
// ---------------------------------------------------------------------------

function fertility(a: number): number {
  if (a < 16 || a > 45) return 0;
  if (a < 30) return 0.85;
  if (a < 35) return 0.7;
  if (a < 40) return 0.45;
  return 0.15;
}

export function childDecisionSystem(w: World, idx: TickIndex): void {
  const c = w.citizens;
  const rng = w.rng.get("children");
  w.cities.forEach((cityState, cityId) => {
    for (const id of idx.byCity[cityId] as number[]) {
      const p = c.partnerId[id] as number;
      if (p === NONE || c.sex[id] !== 0 || c.sex[p] !== 1) continue; // decided once per couple, from the mother's record
      const myAge = age(w, id);
      const fert = fertility(myAge);
      if (fert === 0) continue;
      const kids = livingChildren(w, id);
      const desire = desiredChildren(w, id, p);
      const familyNeed = 1 - (c.need(id, Need.Family) + c.need(p, Need.Family)) / 2;
      const financial = (c.need(id, Need.Financial) + c.need(p, Need.Financial)) / 2;
      const food = c.need(id, Need.Food);
      const h = household(w, id);
      const hunger = Math.max(memoryStrength(w, id, "hunger"), memoryStrength(w, p, "hunger"));
      const opts: Option<boolean>[] = [
        {
          value: true,
          label: "have a child",
          factors: [
            { label: `want a family (${(1 - familyNeed).toFixed(2)} met)`, value: 0.9 * familyNeed },
            { label: `${kids} of about ${desire.toFixed(1)} children wanted`, value: kids < desire ? (0.7 * (desire - kids)) / desire : -0.5 },
            { label: `money security ${financial.toFixed(2)}`, value: -0.6 * (1 - financial) },
            { label: `food ${food.toFixed(2)}`, value: -0.6 * (1 - food) },
            { label: h?.housed ? "have a home" : "no home of their own", value: h?.housed ? 0 : -0.35 },
            { label: "memory of hunger", value: -0.4 * hunger },
            { label: `mother's age ${myAge}`, value: myAge > 37 ? -0.3 : 0 },
          ],
        },
        { value: false, label: "not now", factors: [{ label: "baseline", value: 0.35 }] },
      ];
      const ch = choose(rng, opts, temperature(w, id));
      if (!ch.chosen.value) continue;
      if (!rng.chance(fert)) continue;
      const ev = logEvent(w, "child_decision", cityId, [id, p], `${fullName(w, id)} and ${fullName(w, p)} decided to have a child.`, choiceCauses(ch), 0.03);
      w.scheduler.schedule(w.tick + 9 + rng.int(0, 2), { kind: "birth", motherId: id, fatherId: p, causeEventId: ev });
    }
  });
}

export function giveBirth(w: World, motherId: number, fatherId: number, causeEventId: number): void {
  const c = w.citizens;
  if (!c.alive[motherId]) return;
  const rng = w.rng.get("birth");
  const cityId = c.cityId[motherId] as number;
  const cityState = w.cities[cityId] as CityState;
  const famName = (rng.chance(0.5) ? c.cold[fatherId] : c.cold[motherId])?.familyName ?? familyName(rng, cityId);
  const id = c.add({
    cityId,
    birthTick: w.tick,
    sex: rng.chance(0.5) ? 1 : 0,
    givenName: givenName(rng, cityId),
    familyName: famName,
    motherId,
    fatherId,
  });
  const culture = cultureTraits(cityState.config.culture);
  for (let t = 0; t < TRAIT_COUNT; t++) {
    const parents = (c.trait(motherId, t as Trait) + c.trait(fatherId, t as Trait)) / 2;
    c.setTrait(id, t as Trait, clamp01(0.75 * parents + 0.25 * (culture[t] as number) + rng.normalish() * 0.12));
  }
  c.aptitude[id] = clamp01(0.5 * ((c.aptitude[motherId]! + c.aptitude[fatherId]!) / 2) + 0.25 + rng.normalish() * 0.12);
  c.health[id] = clamp01(0.85 + rng.normalish() * 0.08);
  c.cold[id]!.orientation = randomOrientation(rng);
  c.cold[motherId]?.children.push(id);
  c.cold[fatherId]?.children.push(id);
  const h = household(w, motherId);
  if (h) moveToHousehold(w, id, h);
  else createHousehold(w, cityId, [motherId, id]);
  logEvent(w, "birth", cityId, [id, motherId, fatherId], `${fullName(w, id)} was born to ${fullName(w, motherId)} and ${fullName(w, fatherId)}.`, [
    { eventId: causeEventId, fact: "the parents decided to have a child", weight: 1 },
  ], 0.04);
  w.yearCounters[cityId]!.births++;
  // Childbirth carried real risk in this era.
  if (rng.chance(0.008 * (1.6 - c.health[motherId]!))) {
    killCitizen(w, motherId, "complications in childbirth", [{ fact: `mother's health ${c.health[motherId]!.toFixed(2)}`, weight: 1 }]);
  }
}

// ---------------------------------------------------------------------------
// Upbringing: childhood conditions shape personality (ages 6 and 12)
// ---------------------------------------------------------------------------

export function upbringingSystem(w: World, idx: TickIndex): void {
  const c = w.citizens;
  for (const ids of idx.byCity) {
    for (const id of ids) {
      const months = w.tick - (c.birthTick[id] as number);
      if (months !== 6 * TICKS_PER_YEAR && months !== 12 * TICKS_PER_YEAR) continue;
      const food = c.need(id, Need.Food);
      const fin = c.need(id, Need.Financial);
      const shift = (t: Trait, d: number) => c.setTrait(id, t, clamp01(c.trait(id, t) + d));
      shift(Trait.Stability, (food - 0.5) * 0.08 + (fin - 0.5) * 0.06);
      shift(Trait.Openness, c.inSchool[id] ? 0.04 : -0.03);
      shift(Trait.Ambition, (0.5 - fin) * 0.05);
      const lostParent = memoryStrength(w, id, "lost_parent");
      if (lostParent > 0) shift(Trait.Stability, -0.08 * lostParent);
    }
  }
}

// ---------------------------------------------------------------------------
// Leaving home and retirement (yearly)
// ---------------------------------------------------------------------------

export function leaveHomeSystem(w: World, idx: TickIndex, vacancies: number[]): void {
  const c = w.citizens;
  const rng = w.rng.get("leavehome");
  w.cities.forEach((cityState, cityId) => {
    const cost = monthlyCost(cityState);
    for (const id of idx.byCity[cityId] as number[]) {
      const a = age(w, id);
      if (a < 18 || c.partnerId[id] !== NONE) continue;
      const h = household(w, id);
      if (!h || h.members.length <= 1) continue;
      const withParent = h.members.some((m) => m === c.motherId[id] || m === c.fatherId[id]);
      if (!withParent) continue;
      const monthsSaved = c.wealthCents[id]! / cost;
      const vac = vacancies[cityId] as number;
      const opts: Option<boolean>[] = [
        {
          value: true,
          label: "move out",
          factors: [
            { label: `independence (age ${a})`, value: 0.15 * (c.trait(id, Trait.Extraversion) + c.trait(id, Trait.Ambition)) + 0.04 * (a - 18) },
            { label: `savings for ${monthsSaved.toFixed(0)} months`, value: monthsSaved >= 6 ? 0.3 : -0.6 },
            { label: vac > 0 ? "homes available" : "no homes available", value: vac > 0 ? 0.2 : -0.5 },
          ],
        },
        { value: false, label: "stay with family", factors: [{ label: "family ties", value: 0.45 + 0.1 * c.trait(id, Trait.Agreeableness) }] },
      ];
      const ch = choose(rng, opts, temperature(w, id));
      if (!ch.chosen.value) continue;
      createHousehold(w, cityId, [id]);
      if (vac > 0) vacancies[cityId] = vac - 1;
      logEvent(w, "moved_out", cityId, [id], `${fullName(w, id)} left the family home.`, choiceCauses(ch), 0.02);
    }
  });
}

export function retirementSystem(w: World, idx: TickIndex): void {
  const c = w.citizens;
  const rng = w.rng.get("retirement");
  w.cities.forEach((cityState, cityId) => {
    const cost = monthlyCost(cityState);
    for (const id of idx.byCity[cityId] as number[]) {
      const a = age(w, id);
      if (a < 55 || (c.occupation[id] as number) < 0) continue;
      const months = c.wealthCents[id]! / cost;
      const opts: Option<boolean>[] = [
        {
          value: true,
          label: "retire",
          factors: [
            { label: `age ${a}`, value: 0.07 * (a - 55) },
            { label: `health ${c.health[id]!.toFixed(2)}`, value: 0.8 * (1 - c.health[id]!) },
            { label: `savings for ${months.toFixed(0)} months`, value: months > 36 ? 0.3 : -0.3 },
          ],
        },
        { value: false, label: "keep working", factors: [{ label: `ambition ${c.trait(id, Trait.Ambition).toFixed(2)}`, value: 0.3 + 0.3 * c.trait(id, Trait.Ambition) }] },
      ];
      const ch = choose(rng, opts, temperature(w, id));
      if (!ch.chosen.value) continue;
      c.occupation[id] = Occ.Retired;
      logEvent(w, "retired", cityId, [id], `${fullName(w, id)} retired.`, choiceCauses(ch), 0.02);
    }
  });
}

// ---------------------------------------------------------------------------
// Mortality, death and inheritance (monthly)
// ---------------------------------------------------------------------------

function annualMortality(a: number): number {
  if (a < 1) return 0.12;
  if (a < 5) return 0.025;
  if (a < 15) return 0.004;
  if (a < 50) return 0.006;
  if (a < 65) return 0.015;
  if (a < 75) return 0.04;
  if (a < 85) return 0.11;
  if (a < 95) return 0.25;
  return 0.45;
}

export function mortalitySystem(w: World, idx: TickIndex): void {
  const c = w.citizens;
  const rng = w.rng.get("mortality");
  w.cities.forEach((cityState, cityId) => {
    const ids = idx.byCity[cityId] as number[];
    const pop = ids.length || 1;
    const healers = ids.filter((id) => c.occupation[id] === Occ.Healer).length;
    const care = Math.min(1, (healers * 120) / pop); // 1 healer per 120 people = full coverage
    const harsh = cityState.config.geography.harshness;
    const epidemic = cityState.modifiers.find((m) => m.kind === "epidemic" && m.untilTick >= w.tick);
    for (const id of ids) {
      if (!c.alive[id]) continue;
      const a = age(w, id);
      let health = c.health[id] as number;
      const hungry = (c.hungerMonths[id] as number) >= 2;
      if (a > 30) health -= (0.0012 + harsh * 0.0008) * (a / 50) * (a / 50);
      if (hungry) health -= 0.03;
      else if (a < 40) health += 0.004;
      if (epidemic) health -= 0.01;
      c.health[id] = clamp01(health);
      let m = annualMortality(a) * (0.75 + 0.7 * harsh) * (1 + 1.5 * (1 - c.health[id]!)) * (1 - 0.25 * care);
      if (epidemic) m *= a < 5 || a > 60 ? 4 : 2.5;
      if ((c.hungerMonths[id] as number) >= 4) m += 0.25;
      if (!rng.chance(m / TICKS_PER_YEAR)) continue;
      const causes: { fact: string; weight: number; eventId?: number }[] = [];
      let what: string;
      if (epidemic && rng.chance(0.6)) {
        what = "the epidemic";
        causes.push({ eventId: epidemic.eventId, fact: "an epidemic was spreading", weight: 0.6 });
      } else if ((c.hungerMonths[id] as number) >= 2) {
        what = "starvation";
        const drought = cityState.modifiers.find((x) => x.kind === "drought" && x.untilTick >= w.tick);
        if (drought) causes.push({ eventId: drought.eventId, fact: "drought cut the harvest", weight: 0.4 });
        causes.push({ fact: `${c.hungerMonths[id]} months without enough food`, weight: 0.5 });
      } else what = a < 5 ? "childhood illness" : a >= 70 ? "old age" : rng.chance(0.25) ? "an accident" : "illness";
      causes.push({ fact: `age ${a}`, weight: 0.3 });
      causes.push({ fact: `health ${c.health[id]!.toFixed(2)}`, weight: 0.2 });
      if (care < 0.5) causes.push({ fact: `few healers in ${cityState.config.name} (${healers})`, weight: 0.1 });
      killCitizen(w, id, what, causes);
    }
  });
}

export function killCitizen(w: World, id: number, cause: string, causes: { fact: string; weight: number; eventId?: number }[]): void {
  const c = w.citizens;
  if (!c.alive[id]) return;
  c.alive[id] = 0;
  c.inSchool[id] = 0;
  const cold = c.cold[id];
  const cityId = c.cityId[id] as number;
  const a = age(w, id);
  const descendants = countDescendants(w, id);
  const notable = a >= 90 || descendants >= 40;
  const tail = notable ? ` ${descendants > 0 ? `They leave ${descendants} living descendants.` : ""}` : "";
  const ev = logEvent(w, "death", cityId, [id], `${fullName(w, id)} died of ${cause}, aged ${a}.${tail}`, causes, notable ? 0.5 : a < 12 ? 0.05 : 0.1);
  if (cold) {
    cold.deathTick = w.tick;
    cold.causeOfDeath = cause;
  }
  w.yearCounters[cityId]!.deaths++;

  // Family is affected.
  const partner = c.partnerId[id] as number;
  if (partner !== NONE) {
    c.partnerId[partner] = NONE;
    addMemory(w, partner, "widowed", 0.9, ev);
  }
  const children = (cold?.children ?? []).filter((ch) => c.alive[ch]);
  for (const ch of children) addMemory(w, ch, "lost_parent", age(w, ch) < 16 ? 1 : 0.6, ev);

  // Inheritance: half to the partner, the rest shared among living children.
  let estate = c.wealthCents[id] as number;
  c.wealthCents[id] = 0;
  const h = household(w, id);
  if (partner !== NONE && children.length > 0) {
    const half = Math.floor(estate / 2);
    c.wealthCents[partner]! += half;
    estate -= half;
  } else if (partner !== NONE) {
    c.wealthCents[partner]! += estate;
    estate = 0;
  }
  if (estate > 0 && children.length > 0) {
    const share = Math.floor(estate / children.length);
    for (const ch of children) c.wealthCents[ch]! += share;
    estate -= share * children.length;
  }
  if (estate > 0) {
    const heirs = h ? h.members.filter((m) => m !== id && c.alive[m]) : [];
    if (heirs.length > 0) c.wealthCents[heirs[0] as number]! += estate;
    else w.cities[cityId]!.treasuryCents += estate;
  }
  // Leave the household; an orphaned child moves to a grandparent or relative if possible.
  if (h) {
    h.members = h.members.filter((m) => m !== id);
    c.householdId[id] = NONE;
    const adults = h.members.filter((m) => age(w, m) >= ADULT_AGE);
    if (adults.length === 0 && h.members.length > 0) rehomeOrphans(w, h.members.slice(), cityId);
  }
  if ((c.occupation[id] as number) >= 0) c.occupation[id] = Occ.None;
}

function countDescendants(w: World, id: number): number {
  const c = w.citizens;
  let n = 0;
  const stack = [...(c.cold[id]?.children ?? [])];
  let guard = 0;
  while (stack.length > 0 && guard++ < 2000) {
    const k = stack.pop() as number;
    if (c.alive[k]) n++;
    for (const g of c.cold[k]?.children ?? []) stack.push(g);
  }
  return n;
}

function rehomeOrphans(w: World, kids: number[], cityId: number): void {
  const c = w.citizens;
  for (const kid of kids) {
    const candidates: number[] = [];
    for (const parent of [c.motherId[kid], c.fatherId[kid]]) {
      if (parent === undefined || parent === NONE) continue;
      for (const gp of [c.motherId[parent], c.fatherId[parent]]) if (gp !== undefined && gp !== NONE && c.alive[gp]) candidates.push(gp);
    }
    const target = candidates.map((g) => household(w, g)).find((h) => h !== undefined);
    if (target) moveToHousehold(w, kid, target);
    // Otherwise the siblings stay together in their home, raised by the community (city relief feeds them).
  }
  void cityId;
}

/** Memories fade each year. */
export function memorySystem(w: World): void {
  const c = w.citizens;
  for (let id = 0; id < c.count; id++) {
    if (!c.alive[id]) continue;
    const cold = c.cold[id];
    if (!cold || cold.memories.length === 0) continue;
    for (const m of cold.memories) m.strength *= 0.85;
    cold.memories = cold.memories.filter((m) => m.strength > 0.05);
  }
}
