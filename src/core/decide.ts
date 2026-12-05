/**
 * Utility-based choice. Each option is scored from named factors; one is
 * picked by weighted chance (softmax with a temperature). The factors that
 * mattered most are kept, so the "why" view can show them.
 */
import { dexp } from "./detmath";
import type { Rng } from "./rng";

export interface Factor {
  label: string;
  value: number;
}

export interface Option<T> {
  value: T;
  label: string;
  factors: Factor[];
}

export interface Choice<T> {
  chosen: Option<T>;
  utility: number;
  /** Factors of the chosen option, largest effect first. */
  topFactors: Factor[];
  alternatives: { label: string; utility: number }[];
}

export const utilityOf = (o: Option<unknown>): number => o.factors.reduce((s, f) => s + f.value, 0);

/**
 * Pick by softmax. `temperature` comes from the person: calm, disciplined
 * people choose more consistently (low T), impulsive people more variably.
 */
export function choose<T>(rng: Rng, options: Option<T>[], temperature: number): Choice<T> {
  if (options.length === 0) throw new Error("choose: no options");
  const t = temperature < 0.02 ? 0.02 : temperature;
  const us = options.map(utilityOf);
  const max = Math.max(...us);
  const ws = us.map((u) => dexp((u - max) / t));
  const total = ws.reduce((a, b) => a + b, 0);
  let roll = rng.next() * total;
  let idx = 0;
  for (; idx < ws.length - 1; idx++) {
    roll -= ws[idx] as number;
    if (roll < 0) break;
  }
  const chosen = options[idx] as Option<unknown> as Option<T>;
  return {
    chosen,
    utility: us[idx] as number,
    topFactors: [...chosen.factors].sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, 3),
    alternatives: options
      .map((o, i) => ({ label: o.label, utility: us[i] as number }))
      .filter((_, i) => i !== idx)
      .sort((a, b) => b.utility - a.utility)
      .slice(0, 2),
  };
}

/** Turn a choice into plain-language causes for the event log. */
export function choiceCauses(c: Choice<unknown>): { fact: string; weight: number }[] {
  const total = c.topFactors.reduce((s, f) => s + Math.abs(f.value), 0) || 1;
  const causes = c.topFactors.map((f) => ({ fact: f.label, weight: Math.abs(f.value) / total }));
  if (c.alternatives[0]) causes.push({ fact: `considered instead: ${c.alternatives[0].label}`, weight: 0 });
  return causes;
}
