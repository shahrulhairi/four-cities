/**
 * Town layout: where streets, homes, workplaces, fields and water go in one city.
 *
 * Pure and deterministic. It depends only on the city's index, its geography preset and how
 * many homes each district needs. Home plots are taken nearest-first from a fixed lattice,
 * so a growing town keeps every existing plot and only adds plots further out.
 *
 * Coordinates: world pixels. The map is a gentle 2.5D view: a circle on the ground is drawn
 * as an ellipse squashed by FLAT, so "radius" below is measured on the ground (unsquashed).
 */

export const FLAT = 0.62;
export const DISTRICTS = 6;

export interface Pt {
  x: number;
  y: number;
}

export type SiteKind = "fieldsA" | "fieldsB" | "yard" | "forest" | "quarry" | "dock" | "school" | "healer" | "market";

export interface Site {
  kind: SiteKind;
  x: number;
  y: number;
  /** Polyline from the square's edge to the site's entrance. */
  road: Pt[];
  /** Places where people stand while working here. */
  spots: Pt[];
}

export interface FieldPatch {
  x: number;
  y: number;
  w: number;
  h: number;
  rot: number;
  ripe: boolean;
}

export interface District {
  index: number;
  /** Street from the square's edge outwards. */
  street: Pt[];
  /** Home plots, nearest the square first. */
  plots: Pt[];
}

export interface TownLayout {
  key: string;
  preset: string;
  w: number;
  h: number;
  square: Pt;
  squareR: Pt;
  reach: number;
  districts: District[];
  sites: Record<SiteKind, Site>;
  fields: FieldPatch[];
  water: { kind: "river" | "sea" | "none"; line: Pt[]; width: number };
  bridges: { x: number; y: number; rot: number }[];
  trees: { x: number; y: number; kind: number; s: number }[];
  rocks: { x: number; y: number; s: number }[];
  camp: Pt;
}

/** Deterministic hash to [0,1). */
export function hash01(a: number, b = 0, c = 0): number {
  let x = (a * 374761393 + b * 668265263 + c * 2147483647 + 0x9e3779b9) | 0;
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

const DEG = Math.PI / 180;
const PLOT_DX = 54;
const PLOT_DY = 48;
const R0 = 150; // first homes start this far from the square's centre
const SITE_ANGLE: Record<string, number> = { dock: 270, fieldsA: 330, fieldsB: 30, yard: 90, forest: 150, quarry: 210 };

/** Ground (unsquashed) offset to world point. */
function at(c: Pt, r: number, deg: number): Pt {
  return { x: c.x + Math.cos(deg * DEG) * r, y: c.y + Math.sin(deg * DEG) * r * FLAT };
}

/** Gently bending polyline from a to b, sampled every ~18px. */
export function bend(a: Pt, b: Pt, amount: number): Pt[] {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const n = Math.max(2, Math.ceil(len / 18));
  const nx = -dy / (len || 1), ny = dx / (len || 1);
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const o = Math.sin(t * Math.PI) * amount;
    out.push({ x: a.x + dx * t + nx * o, y: a.y + dy * t + ny * o });
  }
  return out;
}

/** Plots for one district: lattice points inside its 60° wedge, nearest first. */
function districtPlots(cityId: number, d: number, count: number): Pt[] {
  const theta = d * 60;
  // grow the search radius until the wedge holds enough plots
  for (let rMax = 320; ; rMax += 120) {
    const pts: { u: number; v: number; r: number }[] = [];
    const n = Math.ceil(rMax / PLOT_DY) + 1;
    for (let gy = -n; gy <= n; gy++) {
      for (let gx = -n; gx <= n; gx++) {
        // leave some plots as gardens and orchards so streets do not read as a grid
        if (hash01(cityId, gx * 977 + gy, 3 + d) < 0.22) continue;
        const u = gx * PLOT_DX + (gy & 1 ? PLOT_DX / 2 : 0) + (hash01(cityId, gx * 977 + gy, 1) - 0.5) * 18;
        const v = gy * PLOT_DY + (hash01(cityId, gx * 977 + gy, 2) - 0.5) * 14;
        const r = Math.hypot(u, v);
        if (r < R0 || r > rMax) continue;
        let ang = Math.atan2(v, u) / DEG - theta;
        ang = ((ang + 540) % 360) - 180;
        if (Math.abs(ang) > 30) continue;
        // keep clear of the wedge's own street and of the work roads on its edges
        const perpStreet = Math.abs(Math.sin(ang * DEG) * r);
        const perpEdge = Math.abs(Math.sin((30 - Math.abs(ang)) * DEG) * r);
        if (perpStreet < 20 || perpEdge < 24) continue;
        pts.push({ u, v, r });
      }
    }
    if (pts.length >= count || rMax > 4000) {
      pts.sort((a, b) => a.r - b.r || a.u - b.u);
      return pts.slice(0, count).map((p) => ({ x: p.u, y: p.v * FLAT }));
    }
  }
}

/**
 * Build the layout. `homesPerDistrict` is the number of plots each district needs;
 * callers round it up so the layout is rebuilt rarely.
 */
export function buildLayout(cityId: number, preset: string, homesPerDistrict: number[], farmers: number): TownLayout {
  const plotsRel = homesPerDistrict.map((n, d) => districtPlots(cityId, d, n));
  let reach = R0 + 40;
  for (const ps of plotsRel) for (const p of ps) reach = Math.max(reach, Math.hypot(p.x, p.y / FLAT));
  reach = Math.ceil(reach / 60) * 60;

  const margin = 520;
  const w = Math.round(2 * (reach + margin));
  const h = Math.round(2 * (reach * FLAT + margin * 0.8));
  const sq: Pt = { x: w / 2, y: h / 2 + (preset === "river" || preset === "coast" ? 60 : 0) };
  const rnd = (k: number, j = 0) => hash01(cityId, k, j + 50);

  const districts: District[] = plotsRel.map((ps, d) => {
    const far = Math.max(R0 + 30, ...ps.map((p) => Math.hypot(p.x, p.y / FLAT))) + 20;
    return {
      index: d,
      street: bend(at(sq, 80, d * 60), at(sq, far, d * 60), 0),
      plots: ps.map((p) => ({ x: sq.x + p.x, y: sq.y + p.y })),
    };
  });

  const outR = reach + 150;
  const water: TownLayout["water"] = { kind: "none", line: [], width: 0 };
  const waterY = sq.y - outR * FLAT - 90;
  if (preset === "river" || preset === "coast") {
    water.kind = preset === "river" ? "river" : "sea";
    water.width = preset === "river" ? 86 : 0;
    for (let x = -60; x <= w + 60; x += 30) water.line.push({ x, y: waterY + Math.sin(x / 260 + cityId) * 40 + Math.sin(x / 90) * 8 });
  }
  const waterAt = (x: number) => {
    if (!water.line.length) return -1e9;
    const i = Math.max(0, Math.min(water.line.length - 1, Math.round((x + 60) / 30)));
    return water.line[i]!.y;
  };

  const sites = {} as Record<SiteKind, Site>;
  const mk = (kind: SiteKind, pos: Pt, spots: Pt[], bendBy: number, deg: number) => {
    sites[kind] = { kind, x: pos.x, y: pos.y, road: bend(at(sq, 86, deg), pos, bendBy), spots };
  };
  const ring = (c: Pt, n: number, rx: number, ry: number, k: number) =>
    Array.from({ length: n }, (_, i) => ({ x: c.x + (rnd(k, i) - 0.5) * 2 * rx, y: c.y + (rnd(k, i + 99) - 0.5) * 2 * ry }));

  for (const kind of ["fieldsA", "fieldsB", "yard", "forest", "quarry"] as const) {
    const deg = SITE_ANGLE[kind]!;
    const pos = at(sq, outR + (kind === "forest" || kind === "quarry" ? 60 : 0), deg);
    mk(kind, pos, ring(pos, 40, kind.startsWith("fields") ? 120 : 70, kind.startsWith("fields") ? 60 : 36, kind.length * 7), (rnd(kind.length) - 0.5) * 120, deg);
  }
  // traders: a dock by the water, or a warehouse on the north road
  {
    const dockPos = water.kind !== "none" ? { x: sq.x + 40, y: waterAt(sq.x + 40) + 70 } : at(sq, outR, 270);
    mk("dock", dockPos, ring(dockPos, 16, 50, 16, 11), 60, 270);
  }
  // inner sites beside the square
  const school = at(sq, 128, 300 + 30);
  mk("school", school, ring({ x: school.x + 10, y: school.y + 34 }, 60, 64, 16, 12), 0, 330);
  const healer = at(sq, 128, 150);
  mk("healer", healer, ring({ x: healer.x, y: healer.y + 20 }, 8, 18, 8, 13), 0, 150);
  // market: people fill the square and spill along the first stretch of each street
  const marketSpots = ring(sq, 50, 70, 38, 14);
  for (let i = 0; i < 70; i++) {
    const p = at(sq, 100 + rnd(15, i) * 90, Math.floor(rnd(16, i) * 6) * 60 + (rnd(17, i) - 0.5) * 8);
    marketSpots.push(p);
  }
  sites.market = { kind: "market", x: sq.x, y: sq.y, road: [{ x: sq.x, y: sq.y }], spots: marketSpots };

  // fields: one patch per ~8 farmers, split between the two field sites
  const fields: FieldPatch[] = [];
  const patches = Math.max(4, Math.min(60, Math.ceil(farmers / 8)));
  for (let i = 0; i < patches; i++) {
    const s = sites[i % 2 === 0 ? "fieldsA" : "fieldsB"];
    const k = Math.floor(i / 2);
    const ang = k * 2.4 + rnd(70, i);
    const rr = 30 + Math.sqrt(k) * 70;
    fields.push({
      x: s.x + Math.cos(ang) * rr,
      y: s.y + Math.sin(ang) * rr * FLAT,
      w: 90 + rnd(71, i) * 50,
      h: 52 + rnd(72, i) * 26,
      rot: (rnd(73, i) - 0.5) * 0.5,
      ripe: rnd(74, i) < 0.55,
    });
  }
  // put farmers' work spots on the patches
  for (const f of ["fieldsA", "fieldsB"] as const) {
    const own = fields.filter((_, i) => (i % 2 === 0) === (f === "fieldsA"));
    sites[f].spots = Array.from({ length: 60 }, (_, i) => {
      const p = own[i % own.length]!;
      return { x: p.x + (rnd(80, i) - 0.5) * p.w * 0.8, y: p.y + (rnd(81, i) - 0.5) * p.h * 0.7 };
    });
  }

  const bridges: TownLayout["bridges"] = [];
  if (water.kind === "river") {
    // the forest road continues over the river to the far bank
    const fx = sites.forest.x - 120;
    bridges.push({ x: fx, y: waterAt(fx), rot: -0.15 });
  }

  const plotsAbs = districts.flatMap((d) => d.plots);
  // scenery: trees and rocks outside town (and a few garden trees within it), clear of roads, fields and water
  const roads = [...districts.map((d) => d.street), ...Object.values(sites).map((s) => s.road)];
  const nearRoad = (x: number, y: number, r: number) => roads.some((l) => l.some((p) => (p.x - x) ** 2 + (p.y - y) ** 2 < r * r));
  const nearField = (x: number, y: number) => fields.some((f) => Math.abs(x - f.x) < f.w * 0.75 && Math.abs(y - f.y) < f.h * 0.9);
  const inWater = (y: number, x: number) => water.kind !== "none" && (water.kind === "sea" ? y < waterAt(x) + 50 : Math.abs(y - waterAt(x)) < 80);
  const treeDensity = { river: 0.5, coast: 0.35, highland: 0.6, plains: 0.18 }[preset] ?? 0.4;
  const trees: TownLayout["trees"] = [];
  const rocks: TownLayout["rocks"] = [];
  for (let gy = 0; gy < h; gy += 34) {
    for (let gx = 0; gx < w; gx += 34) {
      const x = gx + rnd(gx, gy) * 30, y = gy + rnd(gy, gx) * 30;
      const ground = Math.hypot((x - sq.x), (y - sq.y) / FLAT);
      const forestD = Math.hypot(x - sites.forest.x, (y - sites.forest.y) / FLAT);
      const quarryD = Math.hypot(x - sites.quarry.x, (y - sites.quarry.y) / FLAT);
      if (inWater(y, x)) continue;
      if (quarryD < 110) {
        if (rnd(gx + 3, gy) < 0.35) rocks.push({ x, y, s: 10 + rnd(gx, gy + 5) * 14 });
        continue;
      }
      const inForest = forestD < 190 && forestD > 50;
      const inTown = ground < reach + 70;
      const chance = inForest ? 0.75 : inTown ? (ground > 170 ? 0.1 : 0) : treeDensity * Math.min(1, (ground - reach - 70) / 260);
      if (rnd(gx + 1, gy) > chance) continue;
      if (nearRoad(x, y, 26) || nearField(x, y)) continue;
      if (inTown && plotsAbs.some((p) => Math.abs(p.x - x) < 30 && Math.abs(p.y - y) < 22)) continue;
      if (Math.hypot(x - sites.dock.x, y - sites.dock.y) < 90 || Math.hypot(x - sites.yard.x, y - sites.yard.y) < 90) continue;
      const pine = preset === "highland" ? rnd(gx, gy + 9) < 0.7 : rnd(gx, gy + 9) < 0.15;
      trees.push({ x, y, kind: pine ? 2 : rnd(gx, gy + 7) < 0.5 ? 0 : 1, s: 0.8 + rnd(gx + 2, gy) * 0.5 });
    }
  }
  if (preset === "highland") {
    for (let i = 0; i < 60; i++) {
      const x = rnd(90, i) * w, y = rnd(91, i) * h;
      if (Math.hypot(x - sq.x, (y - sq.y) / FLAT) < reach + 120 || nearRoad(x, y, 40) || nearField(x, y)) continue;
      rocks.push({ x, y, s: 12 + rnd(92, i) * 22 });
    }
  }

  return {
    key: `${cityId}:${preset}:${homesPerDistrict.join(",")}:${patches}`,
    preset,
    w,
    h,
    square: sq,
    squareR: { x: 84, y: 84 * FLAT },
    reach,
    districts,
    sites,
    fields,
    water,
    bridges,
    trees,
    rocks,
    camp: { x: sites.yard.x + 70, y: sites.yard.y + 40 },
  };
}

/** Point on a polyline at distance d from its start, plus the cumulative length table. */
export function lengths(line: Pt[]): number[] {
  const out = [0];
  for (let i = 1; i < line.length; i++) out.push(out[i - 1]! + Math.hypot(line[i]!.x - line[i - 1]!.x, line[i]!.y - line[i - 1]!.y));
  return out;
}

export function pointAt(line: Pt[], cum: number[], d: number, out: Pt): Pt {
  const total = cum[cum.length - 1]!;
  if (d <= 0) return Object.assign(out, line[0]!);
  if (d >= total) return Object.assign(out, line[line.length - 1]!);
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid]! <= d) lo = mid;
    else hi = mid;
  }
  const a = line[lo]!, b = line[hi]!;
  const t = (d - cum[lo]!) / (cum[hi]! - cum[lo]! || 1);
  out.x = a.x + (b.x - a.x) * t;
  out.y = a.y + (b.y - a.y) * t;
  return out;
}

/** Nearest point on a polyline (its foot), used to join a home to its street. */
export function foot(line: Pt[], p: Pt): { pt: Pt; index: number } {
  let best = 0, bd = Infinity;
  for (let i = 0; i < line.length; i++) {
    const d = (line[i]!.x - p.x) ** 2 + (line[i]!.y - p.y) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return { pt: line[best]!, index: best };
}
