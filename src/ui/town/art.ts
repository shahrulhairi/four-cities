/**
 * Original procedural art for the town view. Every building, tree and person is drawn
 * with PixiJS vector shapes once, turned into a texture, and then reused by many sprites,
 * so thousands of figures cost one batched draw instead of thousands of shape draws.
 */
import { Graphics, type Renderer, Texture } from "pixi.js";

export interface Art {
  tex: Texture;
  /** Anchor so that the sprite's position is its foot point on the ground. */
  ax: number;
  ay: number;
}

export function shade(c: number, k: number): number {
  const r = Math.min(255, Math.round(((c >> 16) & 255) * k));
  const g = Math.min(255, Math.round(((c >> 8) & 255) * k));
  const b = Math.min(255, Math.round((c & 255) * k));
  return (r << 16) | (g << 8) | b;
}

const BEAM = 0x6b4426;
const WINDOW = 0xf6d98a;

/** Isometric timber building with a gabled roof; foot point at (0,0). */
function building(g: Graphics, w: number, d: number, h: number, wall: number, roof: number, lit = true) {
  const cw = w * 0.87, cd = d * 0.5;
  g.ellipse(6, 3, w * 0.95, d * 0.42).fill({ color: 0x28321a, alpha: 0.26 });
  g.poly([-cw, -cd, 0, 0, 0, -h, -cw, -cd - h]).fill(shade(wall, 0.82));
  g.poly([0, 0, cw * 0.8, -cd * 0.8, cw * 0.8, -cd * 0.8 - h, 0, -h]).fill(wall);
  g.moveTo(0, 0).lineTo(0, -h).moveTo(-cw, -cd).lineTo(-cw, -cd - h).moveTo(-cw, -cd - h * 0.5).lineTo(0, -h * 0.5).stroke({ width: 1.4, color: BEAM });
  const win = lit ? WINDOW : 0x7d7468;
  g.rect(-cw * 0.7, -cd * 0.7 - h * 0.8, 5, 6).fill(win);
  g.rect(cw * 0.3, -cd * 0.3 - h * 0.8, 5, 6).fill(win);
  g.poly([-cw * 0.45, -cd * 0.45, -cw * 0.3, -cd * 0.3, -cw * 0.3, -cd * 0.3 - h * 0.45, -cw * 0.45, -cd * 0.45 - h * 0.45]).fill(0x5a3a22);
  const rh = h * 0.9;
  g.poly([-cw - 4, -cd - h + 2, -cw * 0.1, -cd * 0.1 - h - rh, cw * 0.85 + 2, -cd * 0.85 - h - rh * 0.05 + 2, cw * 0.85, -cd * 0.85 - h + 2, 0, -h + 4]).fill(roof);
  g.poly([0, -h + 4, cw * 0.85, -cd * 0.85 - h + 2, cw * 0.85 + 2, -cd * 0.85 - h - rh * 0.05 + 2]).fill(shade(roof, 0.78));
  g.moveTo(-cw - 4, -cd - h + 2).lineTo(-cw * 0.1, -cd * 0.1 - h - rh).stroke({ width: 2, color: shade(roof, 1.25) });
  return { cw, cd, rh };
}

function bake(r: Renderer, g: Graphics, res = 2): Art {
  const b = g.getLocalBounds();
  const tex = r.generateTexture({ target: g, resolution: res, antialias: true });
  g.destroy();
  return { tex, ax: -b.minX / (b.maxX - b.minX), ay: -b.minY / (b.maxY - b.minY) };
}

export const WALLS = [0xe9d6ae, 0xf0e0bf, 0xf4e7cc, 0xe6dccb];
export const ROOFS = [
  [0xc9a35a, 0xbf9850, 0xd1ad66], // thatch: poorer districts
  [0xd0603e, 0xc4553a, 0xd9774a, 0xb8532f], // clay tiles
  [0x5a6f8c, 0x4f5f78, 0x6b5d7a], // slate: wealthier districts
];

export interface ArtSet {
  house: (tier: number, variant: number, lit: boolean) => Art;
  frame: Art;
  school: Art;
  healer: Art;
  warehouse: Art;
  mill: Art;
  vanes: Art;
  stalls: Art[];
  boat: Art;
  yard: Art;
  tent: Art;
  trees: Art[];
  rock: Art;
  puff: Art;
  ring: Art;
  person: (color: number, carry: number, pose: number) => Art;
}

export function makeArt(r: Renderer): ArtSet {
  const houseCache = new Map<string, Art>();
  const personCache = new Map<string, Art>();

  const house = (tier: number, variant: number, lit: boolean): Art => {
    const key = `${tier}:${variant}:${lit}`;
    let a = houseCache.get(key);
    if (a) return a;
    const g = new Graphics();
    const roofs = ROOFS[tier]!;
    const w = [22, 27, 34][tier]!, h = [15, 19, 24][tier]!;
    const wall = tier === 2 ? [0xdcd6c8, 0xe8e0cf][variant % 2]! : WALLS[variant % WALLS.length]!;
    const { cw, cd, rh } = building(g, w + (variant % 3) * 2, w, h, wall, roofs[variant % roofs.length]!, lit);
    if (tier > 0 || variant % 2 === 0) g.rect(-cw * 0.55, -cd * 0.55 - h - rh * 0.55, 6, 12).fill(0x8b5a3c);
    a = bake(r, g);
    houseCache.set(key, a);
    return a;
  };

  // house frame under construction
  const fg = new Graphics();
  fg.ellipse(4, 2, 26, 10).fill({ color: 0x8a6a40, alpha: 0.35 });
  const posts: [number, number][] = [[-22, -11], [0, 0], [18, -9], [-4, -20]];
  for (const [x, y] of posts) fg.moveTo(x, y).lineTo(x, y - 24).stroke({ width: 2.5, color: 0x8a5a34 });
  fg.moveTo(-22, -35).lineTo(0, -24).lineTo(18, -33).lineTo(-4, -44).lineTo(-22, -35).stroke({ width: 2.5, color: 0x8a5a34 });
  fg.moveTo(-22, -35).lineTo(-9, -52).lineTo(18, -33).stroke({ width: 2, color: 0xa8703f });
  fg.rect(8, -4, 18, 4).fill(0xc9935a);
  fg.rect(10, -8, 16, 4).fill(0xb8834f);
  const frame = bake(r, fg);

  const sg = new Graphics();
  {
    const { rh } = building(sg, 50, 42, 30, 0xf4ead6, 0x4f7fa8);
    const top = -30 - rh;
    sg.rect(-8, top - 20, 14, 24).fill(0xf4ead6);
    sg.poly([-12, top - 20, -1, top - 38, 10, top - 20]).fill(0x4f7fa8);
    sg.circle(-1, top - 10, 4).fill(0xe9b04a);
  }
  const school = bake(r, sg);

  const hg = new Graphics();
  {
    const { cw, cd } = building(hg, 34, 32, 22, 0xf2ead8, 0x7a9a6a);
    hg.rect(cw * 0.25, -cd * 0.25 - 14, 11, 11).fill(0xffffff);
    hg.rect(cw * 0.25 + 4, -cd * 0.25 - 13, 3, 9).fill(0xc9584a);
    hg.rect(cw * 0.25 + 1, -cd * 0.25 - 10, 9, 3).fill(0xc9584a);
  }
  const healer = bake(r, hg);

  const wg = new Graphics();
  building(wg, 50, 40, 24, 0xe3cfa4, 0x7a6a5a);
  wg.rect(-36, -6, 10, 7).fill(0xb8834f);
  wg.rect(-30, -11, 10, 7).fill(0xa8703f);
  const warehouse = bake(r, wg);

  const mg = new Graphics();
  building(mg, 30, 30, 44, 0xefe2c6, 0x8a5a3c);
  const mill = bake(r, mg);
  const vg = new Graphics();
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const p = (x: number, y: number) => [x * ca - y * sa, x * sa + y * ca] as const;
    vg.moveTo(0, 0).lineTo(...p(0, -44)).stroke({ width: 3, color: BEAM });
    const q = [p(2, -42), p(12, -42), p(12, -10), p(2, -10)].flat();
    vg.poly(q).fill(0xf7f0df).stroke({ width: 1.5, color: BEAM });
  }
  vg.circle(0, 0, 4).fill(BEAM);
  const vanes = bake(r, vg);
  vanes.ax = 0.5;
  vanes.ay = 0.5;

  const stalls = [0xd8665a, 0xe9b04a, 0x5f9fc8, 0x7fb069].map((c) => {
    const g = new Graphics();
    g.ellipse(3, 2, 15, 5).fill({ color: 0x28321a, alpha: 0.25 });
    g.rect(-11, -12, 2, 12).fill(0x8a5a34);
    g.rect(9, -12, 2, 12).fill(0x8a5a34);
    g.rect(-12, -6, 24, 6).fill(0xd9bf86);
    g.circle(-6, -7, 2).fill(0xd8665a);
    g.circle(-1, -7, 2).fill(0xe9b04a);
    g.circle(5, -7, 2).fill(0x7fb069);
    g.poly([-15, -12, 0, -22, 15, -12]).fill(c);
    g.poly([-5, -15.5, 0, -22, 5, -15.5]).fill({ color: 0xffffff, alpha: 0.5 });
    return bake(r, g);
  });

  const bg = new Graphics();
  bg.poly([-25, -4, 25, -14, 17, 2, -17, 8]).fill(0x8a5a34);
  bg.moveTo(0, -8).lineTo(0, -42).stroke({ width: 2, color: BEAM });
  bg.poly([2, -40, 20, -16, 2, -16]).fill(0xf7f0df);
  const boat = bake(r, bg);

  const yg = new Graphics();
  yg.ellipse(0, 0, 50, 22).fill({ color: 0xb89a63, alpha: 0.6 });
  for (let k = 0; k < 4; k++) {
    yg.rect(-40 + k * 3, -6 - k * 4, 30, 4).fill(k % 2 ? 0xb8834f : 0xa8703f);
    yg.circle(-10 + k * 3, -4 - k * 4, 2).fill(0xd9a86a);
  }
  yg.poly([10, -2, 30, -12, 46, -4, 26, 6]).fill(0xc9b28a);
  yg.moveTo(18, 0).lineTo(18, -26).moveTo(38, -8).lineTo(38, -30).stroke({ width: 2, color: 0x8a5a34 });
  yg.poly([14, -26, 28, -36, 42, -30, 28, -20]).fill(0xa8703f);
  const yard = bake(r, yg);

  const tg = new Graphics();
  tg.ellipse(2, 1, 12, 4).fill({ color: 0x28321a, alpha: 0.25 });
  tg.poly([-11, 0, 0, -14, 11, 0]).fill(0xcab48a);
  tg.poly([0, -14, 11, 0, 4, 0]).fill(0xb09a70);
  tg.poly([-2, 0, 0, -6, 2, 0]).fill(0x5a3a22);
  const tent = bake(r, tg);

  const trees = [0, 1, 2].map((kind) => {
    const g = new Graphics();
    const s = 14;
    g.ellipse(4, 2, s * 0.9, s * 0.35).fill({ color: 0x28321a, alpha: 0.28 });
    g.rect(-2, -s * 0.6, 4, s * 0.6).fill(0x7a5233);
    if (kind === 2) {
      for (let k = 0; k < 3; k++) g.poly([-s * (0.8 - k * 0.18), -s * (0.5 + k * 0.6), 0, -s * (1.5 + k * 0.6), s * (0.8 - k * 0.18), -s * (0.5 + k * 0.6)]).fill(k % 2 ? 0x3d6e45 : 0x2f5e3a);
    } else {
      const base = kind === 0 ? [0x3f7a3a, 0x58a04a, 0x7cc25e] : [0x4a8a3e, 0x6ab152, 0x93cf6d];
      g.circle(0, -s * 1.05, s * 0.75).fill(base[0]!);
      g.circle(-s * 0.2, -s * 1.2, s * 0.5).fill(base[1]!);
      g.circle(-s * 0.3, -s * 1.35, s * 0.22).fill(base[2]!);
    }
    return bake(r, g);
  });

  const rg = new Graphics();
  rg.ellipse(3, 2, 10, 4).fill({ color: 0x28321a, alpha: 0.25 });
  rg.poly([-10, 0, -4, -11, 6, -9, 10, 0]).fill(0x9a948a);
  rg.poly([-10, 0, -4, -11, 0, 0]).fill(0xb9b3a8);
  const rock = bake(r, rg);

  const pg = new Graphics();
  pg.circle(0, 0, 6).fill(0xf5f0e6);
  const puff = bake(r, pg);
  puff.ax = puff.ay = 0.5;

  const ig = new Graphics();
  ig.ellipse(0, 0, 10, 5).stroke({ width: 2.5, color: 0xe9b04a });
  const ring = bake(r, ig, 3);
  ring.ax = ring.ay = 0.5;

  /** Tiny citizen. pose 0/1 = walking steps, 2 = bending at work, 3 = standing. */
  const person = (color: number, carry: number, pose: number): Art => {
    const key = `${color}:${carry}:${pose}`;
    let a = personCache.get(key);
    if (a) return a;
    const g = new Graphics();
    const bendy = pose === 2;
    g.ellipse(1, 0.5, 4, 1.6).fill({ color: 0x28321a, alpha: 0.3 });
    const step = pose === 0 ? 1 : pose === 1 ? -1 : 0;
    g.rect(-2 + step * 0.6, -4, 1.6, 4).fill(0x4a3426);
    g.rect(0.6 - step * 0.6, -4, 1.6, 4).fill(0x4a3426);
    g.roundRect(-3, -11 + (bendy ? 2 : 0), 6, 8, 2.5).fill(color);
    g.circle(bendy ? 2 : 0, -13.5 + (bendy ? 3 : 0), 2.6).fill(0xf2c9a0);
    if (carry === 1) g.ellipse(-3.5, -12, 3.2, 4).fill(0xe8dcc0).stroke({ width: 0.8, color: 0xb8a77f });
    if (carry === 2) {
      g.rect(-7, -15, 14, 3).fill(0x8a5a34);
      g.circle(7, -13.5, 1.6).fill(0xc9935a);
    }
    if (carry === 3) {
      g.rect(2, -9, 5, 4).fill(0xc9935a);
      g.circle(4.5, -9.5, 1.5).fill(0xd8665a);
    }
    if (carry === 4) g.rect(-3, -17.5, 6, 4).fill(0xb9b3a8);
    a = bake(r, g, 4);
    personCache.set(key, a);
    return a;
  };

  return { house, frame, school, healer, warehouse, mill, vanes, stalls, boat, yard, tent, trees, rock, puff, ring, person };
}

export function emptyTexture(): Texture {
  return Texture.EMPTY;
}
