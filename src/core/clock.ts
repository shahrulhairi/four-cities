/** 1 tick = 1 month. 12 ticks = 1 year. */
export const TICKS_PER_YEAR = 12;

export function yearOf(tick: number): number {
  return Math.floor(tick / TICKS_PER_YEAR);
}

export function monthOf(tick: number): number {
  return tick % TICKS_PER_YEAR;
}

export function isYearStart(tick: number): boolean {
  return tick % TICKS_PER_YEAR === 0;
}

/** Age in whole years for someone born at `birthTick`. */
export function ageAt(birthTick: number, tick: number): number {
  return Math.floor((tick - birthTick) / TICKS_PER_YEAR);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatDate(tick: number): string {
  return `${MONTHS[monthOf(tick)]} Year ${yearOf(tick)}`;
}

/** Simulation speeds, as ticks per real second. 0 = paused, Infinity = as fast as possible. */
export const SPEEDS = {
  paused: 0,
  normal: TICKS_PER_YEAR / 60, // 1 year per minute
  fast: TICKS_PER_YEAR / 10, // 1 year per 10 seconds
  veryFast: Infinity,
} as const;

export type SpeedName = keyof typeof SPEEDS;
