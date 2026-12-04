/**
 * City setup. The Architect sets society-level conditions only: geography,
 * resources, population, laws and culture dials. Never individual citizens.
 */

export interface CultureDials {
  /** Each 0..1. Nudges the personality of every child raised in the city. */
  education: number;
  tradition: number;
  familySize: number;
  ambition: number;
  trust: number;
}

export interface Geography {
  terrain: "river" | "coast" | "highland" | "plains";
  fertility: number; // 0..1, food per farmer
  ore: number; // 0..1
  timber: number; // 0..1
  harshness: number; // 0..1, raises illness and death risk
  disasterRisk: number; // 0..1
}

export interface CityConfig {
  name: string;
  preset: Geography["terrain"];
  population: number;
  geography: Geography;
  culture: CultureDials;
}

export interface CityState {
  id: number;
  config: CityConfig;
  foodStock: number; // in person-months of food
}

export const PRESETS: Record<Geography["terrain"], Omit<CityConfig, "name" | "population">> = {
  river: {
    preset: "river",
    geography: { terrain: "river", fertility: 0.85, ore: 0.15, timber: 0.5, harshness: 0.2, disasterRisk: 0.35 },
    culture: { education: 0.5, tradition: 0.6, familySize: 0.6, ambition: 0.4, trust: 0.6 },
  },
  coast: {
    preset: "coast",
    geography: { terrain: "coast", fertility: 0.45, ore: 0.2, timber: 0.4, harshness: 0.3, disasterRisk: 0.4 },
    culture: { education: 0.55, tradition: 0.4, familySize: 0.45, ambition: 0.65, trust: 0.5 },
  },
  highland: {
    preset: "highland",
    geography: { terrain: "highland", fertility: 0.35, ore: 0.85, timber: 0.7, harshness: 0.6, disasterRisk: 0.25 },
    culture: { education: 0.45, tradition: 0.7, familySize: 0.55, ambition: 0.5, trust: 0.55 },
  },
  plains: {
    preset: "plains",
    geography: { terrain: "plains", fertility: 0.6, ore: 0.3, timber: 0.25, harshness: 0.45, disasterRisk: 0.45 },
    culture: { education: 0.4, tradition: 0.5, familySize: 0.65, ambition: 0.55, trust: 0.45 },
  },
};

export function defaultCities(): CityConfig[] {
  return [
    { name: "Vael", population: 500, ...PRESETS.river },
    { name: "Port Ister", population: 500, ...PRESETS.coast },
    { name: "Karrow", population: 500, ...PRESETS.highland },
    { name: "Dunmere", population: 500, ...PRESETS.plains },
  ];
}
