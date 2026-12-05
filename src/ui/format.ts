import { formatDate } from "../core/clock";

export { formatDate };

export const OCC_COLORS = [0x7fb069, 0xd9a05b, 0x6aa9e9, 0xe86f8a, 0xb38cf0, 0x9a8f80];
export const OCC_LABELS = ["Farmer", "Builder", "Teacher", "Healer", "Trader", "Labourer"];
export const cssColor = (n: number) => `#${n.toString(16).padStart(6, "0")}`;

export const TRAIT_ENDS: Record<string, [string, string]> = {
  openness: ["Conventional", "Curious"],
  conscientiousness: ["Spontaneous", "Disciplined"],
  extraversion: ["Introverted", "Extroverted"],
  agreeableness: ["Competitive", "Empathetic"],
  stability: ["Anxious", "Calm"],
  ambition: ["Content", "Ambitious"],
  riskAppetite: ["Cautious", "Risk-taking"],
};

/** Trait words shown when an axis is strong. */
export function traitWords(traits: { name: string; value: number }[]): string[] {
  const out: string[] = [];
  for (const t of traits) {
    const ends = TRAIT_ENDS[t.name];
    if (!ends) continue;
    if (t.value >= 0.68) out.push(ends[1]);
    else if (t.value <= 0.32) out.push(ends[0]);
  }
  return out;
}

export const pct = (v: number) => `${Math.round(v * 100)}%`;

export const CONDITION_LABELS: Record<string, string> = { harvest: "Favourable seasons", drought: "Drought", epidemic: "Epidemic" };

export const EVENT_ICONS: Record<string, string> = {
  providence: "✦",
  famine: "⚠",
  weather: "☁",
  outbreak: "✚",
  city_milestone: "▲",
  birth: "●",
  death: "✝",
  partnership: "♥",
  separation: "⨯",
  job: "⚒",
  job_lost: "⚒",
  graduation: "✎",
  moved_out: "⌂",
  retired: "☾",
  child_decision: "◌",
  world_founded: "◆",
};

export const MEMORY_LABELS: Record<string, string> = {
  hunger: "went hungry",
  job_lost: "lost their job",
  widowed: "lost their partner",
  lost_parent: "lost a parent",
  separated: "went through a separation",
};
