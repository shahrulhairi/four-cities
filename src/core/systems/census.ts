import { Edu, Need } from "../citizens";
import { yearOf } from "../clock";
import { ADULT_AGE, age, type TickIndex } from "../helpers";
import type { World } from "../state";

/** Yearly statistics, each computed from individual records. */
export function censusSystem(w: World, idx: TickIndex): void {
  const c = w.citizens;
  w.cities.forEach((city, cityId) => {
    const ids = idx.byCity[cityId] as number[];
    let ageSum = 0, working = 0, employed = 0, older = 0, literate = 0, adults = 0, wealth = 0, food = 0, mood = 0;
    for (const id of ids) {
      const a = age(w, id);
      ageSum += a;
      food += c.need(id, Need.Food);
      mood += c.mood[id]!;
      if (a >= 15) {
        older++;
        if ((c.education[id] as number) >= Edu.Primary) literate++;
      }
      if (a >= ADULT_AGE) {
        adults++;
        wealth += c.wealthCents[id]!;
      }
      if (a >= ADULT_AGE && a < 60 && !c.inSchool[id]) {
        working++;
        if ((c.occupation[id] as number) >= 0) employed++;
      }
    }
    const n = ids.length || 1;
    const counters = w.yearCounters[cityId]!;
    w.stats[cityId]!.push({
      year: yearOf(w.tick) - 1,
      population: ids.length,
      births: counters.births,
      deaths: counters.deaths,
      averageAge: ageSum / n,
      employment: working ? employed / working : 0,
      literacy: older ? literate / older : 0,
      averageWealth: adults ? wealth / adults / 100 : 0,
      foodSecurity: food / n,
      wellbeing: (mood / n + 1) / 2,
      households: w.households.filter((h) => h.cityId === cityId && h.members.length > 0).length,
    });
    counters.births = 0;
    counters.deaths = 0;
    void city;
  });
}
