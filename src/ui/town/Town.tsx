import { Application, Container, Graphics, Sprite, Text, TextStyle } from "pixi.js";
import { useEffect, useRef } from "react";
import type { CityView } from "../../worker/protocol";
import { agentAt, type Agent, type AgentState, HouseBook, newState, planAgents, plotBudget, ROLE_LABEL, type Role } from "./agents";
import { type Art, type ArtSet, makeArt } from "./art";
import { buildLayout, FLAT, hash01, type Pt, type TownLayout } from "./layout";

export type Lens = "village" | "literacy" | "mood";

export const ROLE_COLORS: Record<Role, number> = {
  farmer: 0x7fb069,
  builder: 0xd9a05b,
  teacher: 0x5f9fc8,
  healer: 0xe47d8f,
  trader: 0xa985e0,
  labourer: 0x9a8f80,
  retired: 0xd8d0c0,
  idle: 0xd8665a,
  pupil: 0xf2d16b,
  child: 0xf2d16b,
};

const GROUND: Record<string, number> = { river: 0x7fae55, coast: 0x86b35a, highland: 0x6f9a4e, plains: 0xb3b066 };
const MOOD_COLORS = [0xc9584a, 0xe08a4a, 0xe9c25a, 0x9cc25e, 0x5fa85a];

export interface Hover {
  x: number;
  y: number;
  text: string;
}

interface Props {
  view: CityView;
  preset: string;
  lens: Lens;
  paused: boolean;
  selectedId: number | null;
  onPick: (id: number) => void;
  onHover: (h: Hover | null) => void;
  onSelectedDoing: (text: string) => void;
}

/** Everything the renderer keeps between frames. Lives outside React so updates are cheap. */
class Scene {
  app: Application;
  art: ArtSet;
  world = new Container();
  ground = new Graphics();
  objects = new Container();
  overlay = new Container();
  labels = new Container();
  layout: TownLayout | null = null;
  book = new HouseBook();
  agents: Agent[] = [];
  states: AgentState[] = [];
  walkerSprites: Sprite[] = [];
  houseSprites: Sprite[] = [];
  tentSprites: Sprite[] = [];
  staticSprites: Sprite[] = [];
  chimneys: Pt[] = [];
  puffs: { s: Sprite; life: number; at: Pt }[] = [];
  vanes: Sprite | null = null;
  ring: Sprite;
  view: CityView | null = null;
  props: Props;
  time = 20;
  cityKey = "";
  lastDoing = 0;
  fitted = false;

  constructor(app: Application, props: Props) {
    this.app = app;
    this.props = props;
    this.art = makeArt(app.renderer);
    this.objects.sortableChildren = true;
    this.world.addChild(this.ground, this.objects, this.overlay, this.labels);
    app.stage.addChild(this.world);
    this.ring = new Sprite(this.art.ring.tex);
    this.ring.anchor.set(0.5);
    this.ring.visible = false;
    this.overlay.addChild(this.ring);
    for (let k = 0; k < 60; k++) {
      const s = new Sprite(this.art.puff.tex);
      s.anchor.set(0.5);
      s.visible = false;
      this.objects.addChild(s);
      this.puffs.push({ s, life: k / 60, at: { x: 0, y: 0 } });
    }
    app.ticker.add((t) => this.frame(t.deltaMS / 1000));
  }

  sprite(a: Art, x: number, y: number, z = y): Sprite {
    const s = new Sprite(a.tex);
    s.anchor.set(a.ax, a.ay);
    s.position.set(x, y);
    s.zIndex = z;
    return s;
  }

  update(view: CityView, props: Props) {
    this.props = props;
    this.view = view;
    const key = `${view.cityId}:${props.preset}`;
    if (key !== this.cityKey) {
      this.cityKey = key;
      this.book = new HouseBook();
      this.layout = null;
      this.fitted = false;
    }
    this.book.sync(view);
    const budget = plotBudget(this.book.needed);
    const farmersBucket = Math.ceil(((view.jobFilled[0] ?? 0) + 1) / 40) * 40;
    const want = buildLayout(view.cityId, props.preset, budget, farmersBucket);
    if (!this.layout || want.key !== this.layout.key) {
      this.layout = want;
      this.drawGround();
      this.placeStatic();
      if (!this.fitted) this.fit();
    }
    this.placeHouses();
    const frames = this.book.houses.filter((h) => h.kind === "frame").map((h) => this.layout!.districts[h.d]!.plots[h.slot]!).filter(Boolean);
    this.agents = planAgents(view, this.layout, this.book, frames);
    while (this.states.length < this.agents.length) this.states.push(newState());
    while (this.walkerSprites.length < this.agents.length) {
      const s = new Sprite();
      this.objects.addChild(s);
      this.walkerSprites.push(s);
    }
    for (let i = this.agents.length; i < this.walkerSprites.length; i++) this.walkerSprites[i]!.visible = false;
    this.updateLabels();
    if (props.paused) this.frame(0);
  }

  fit() {
    const L = this.layout!;
    const W = this.app.screen.width, H = this.app.screen.height;
    // start close enough to see people; the player zooms out for the whole town
    const whole = Math.min(W / (2 * (L.reach + 140)), H / (2 * (L.reach * FLAT + 160)));
    const s = Math.max(0.75, Math.min(1.3, whole * 2.4));
    this.world.scale.set(s);
    this.world.position.set(W / 2 - L.square.x * s, H / 2 - L.square.y * s);
    this.fitted = true;
    this.rescaleLabels();
  }

  drawGround() {
    const L = this.layout!;
    const g = this.ground;
    g.clear();
    const base = GROUND[L.preset] ?? 0x7fae55;
    g.rect(-2000, -2000, L.w + 4000, L.h + 4000).fill(base);
    for (let i = 0; i < 90; i++) {
      const x = hash01(i, 1, 3) * L.w, y = hash01(i, 2, 3) * L.h;
      g.ellipse(x, y, 60 + hash01(i, 3, 3) * 140, 30 + hash01(i, 4, 3) * 60).fill({ color: i % 2 ? 0xffffff : 0x2a4a1a, alpha: 0.05 });
    }
    // water
    const line = L.water.line;
    if (L.water.kind === "river") {
      const stroke = (w: number, color: number) => {
        g.moveTo(line[0]!.x, line[0]!.y);
        for (const p of line) g.lineTo(p.x, p.y);
        g.stroke({ width: w, color, join: "round", cap: "round" });
      };
      stroke(L.water.width + 14, 0xc9b67a);
      stroke(L.water.width, 0x5e9fbf);
      stroke(L.water.width * 0.6, 0x73b6d2);
    } else if (L.water.kind === "sea") {
      g.moveTo(line[0]!.x, line[0]!.y);
      for (const p of line) g.lineTo(p.x, p.y);
      g.stroke({ width: 70, color: 0xe6d6a2, join: "round" });
      g.poly([-2000, -2000, ...line.flatMap((p) => [p.x, p.y - 12]), L.w + 2000, -2000]).fill(0x5e9fbf);
      g.poly([-2000, -2000, ...line.flatMap((p) => [p.x, p.y - 40]), L.w + 2000, -2000]).fill(0x4f8fb0);
    }
    for (let i = 0; i < line.length - 1; i += 3) {
      const p = line[i]!;
      g.moveTo(p.x - 10, p.y + (L.water.kind === "sea" ? -26 : 4)).quadraticCurveTo(p.x, p.y - 4 - (L.water.kind === "sea" ? 30 : 0), p.x + 10, p.y + (L.water.kind === "sea" ? -26 : 4)).stroke({ width: 2, color: 0xffffff, alpha: 0.35 });
    }
    // fields
    for (const f of L.fields) {
      const col = f.ripe ? 0xe3c35a : 0xb9cf5e;
      const c = Math.cos(f.rot), s = Math.sin(f.rot);
      const pt = (u: number, v: number) => [f.x + u * c - v * s, f.y + (u * s + v * c) * 0.9] as const;
      const quad = (hw: number, hh: number) => [pt(-hw, -hh), pt(hw, -hh), pt(hw, hh), pt(-hw, hh)].flat();
      g.poly(quad(f.w / 2 + 3, f.h / 2 + 3)).fill(0x8f7a45);
      g.poly(quad(f.w / 2, f.h / 2)).fill(col);
      for (let u = -f.w / 2 + 6; u < f.w / 2; u += 8) g.moveTo(...pt(u, -f.h / 2 + 2)).lineTo(...pt(u, f.h / 2 - 2));
      g.stroke({ width: 1.5, color: col === 0xe3c35a ? 0xc9a94a : 0x9fb54e });
    }
    // roads
    const roads = [...L.districts.map((d) => d.street), ...Object.values(L.sites).filter((s) => s.kind !== "market").map((s) => s.road)];
    if (L.bridges.length) {
      const fr = L.sites.forest;
      roads.push([fr.road[fr.road.length - 1]!, { x: L.bridges[0]!.x, y: L.bridges[0]!.y + 60 }, { x: L.bridges[0]!.x - 20, y: L.bridges[0]!.y - 90 }]);
    }
    for (const [w, color] of [[20, 0xb89a63], [14, 0xd9bf86]] as const) {
      for (const r of roads) {
        g.moveTo(r[0]!.x, r[0]!.y);
        for (const p of r) g.lineTo(p.x, p.y);
        g.stroke({ width: w, color, join: "round", cap: "round" });
      }
    }
    for (const b of L.bridges) {
      const c = Math.cos(b.rot + Math.PI / 2), s = Math.sin(b.rot + Math.PI / 2);
      const pt = (u: number, v: number) => [b.x + u * c - v * s, b.y + u * s + v * c] as const;
      g.poly([pt(-60, -13), pt(60, -13), pt(60, 13), pt(-60, 13)].flat()).fill(0x9b6a3c);
      for (let u = -56; u < 58; u += 8) g.poly([pt(u, -13), pt(u + 5, -13), pt(u + 5, 13), pt(u, 13)].flat()).fill(0xb8834f);
    }
    if (L.water.kind !== "none") {
      const d = L.sites.dock;
      g.poly([d.x + 30, d.y - 10, d.x + 50, d.y - 10, d.x + 50, d.y - 90, d.x + 30, d.y - 90]).fill(0x9b6a3c);
    }
    // the square and the camp
    g.ellipse(L.square.x, L.square.y, L.squareR.x, L.squareR.y).fill(0xcdb98f).stroke({ width: 2, color: 0xb29c6e });
    g.ellipse(L.camp.x, L.camp.y, 60, 26).fill({ color: 0xa88f5f, alpha: 0.5 });
  }

  placeStatic() {
    const L = this.layout!;
    const A = this.art;
    for (const s of this.staticSprites) s.destroy();
    this.staticSprites = [];
    const add = (s: Sprite) => {
      this.objects.addChild(s);
      this.staticSprites.push(s);
      return s;
    };
    for (const t of L.trees) add(this.sprite(A.trees[t.kind]!, t.x, t.y)).scale.set(t.s);
    for (const r of L.rocks) add(this.sprite(A.rock, r.x, r.y)).scale.set(r.s / 10);
    add(this.sprite(A.school, L.sites.school.x, L.sites.school.y));
    add(this.sprite(A.healer, L.sites.healer.x, L.sites.healer.y));
    add(this.sprite(A.yard, L.sites.yard.x, L.sites.yard.y));
    const dock = L.sites.dock;
    add(this.sprite(A.warehouse, dock.x - 30, dock.y));
    if (L.water.kind !== "none") add(this.sprite(A.boat, dock.x + 70, dock.y - 80));
    const road = L.sites.fieldsA.road;
    const mp = road[Math.floor(road.length * 0.8)]!;
    const millPos = { x: mp.x + 36, y: mp.y - 14 };
    add(this.sprite(A.mill, millPos.x, millPos.y));
    this.vanes = add(this.sprite(A.vanes, millPos.x - 5, millPos.y - 52, millPos.y + 1));
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + 0.4;
      add(this.sprite(A.stalls[k % 4]!, L.square.x + Math.cos(a) * 52, L.square.y + Math.sin(a) * 30));
    }
  }

  placeHouses() {
    const L = this.layout!;
    const view = this.view!;
    const homeless = new Set<number>();
    for (let i = 0; i < view.ids.length; i++) if (!view.housed[i]) homeless.add(view.household[i]!);
    const houses = this.book.houses;
    while (this.houseSprites.length < houses.length) {
      const s = new Sprite();
      this.objects.addChild(s);
      this.houseSprites.push(s);
    }
    this.chimneys = [];
    houses.forEach((h, i) => {
      const s = this.houseSprites[i]!;
      const p = L.districts[h.d]!.plots[h.slot];
      if (!p) {
        s.visible = false;
        return;
      }
      // richer districts lean to slate roofs, poorer to thatch, with some mixing
      const mix = hash01(h.d, h.slot, 6);
      const tier = Math.max(0, Math.min(2, (h.d <= 1 ? 0 : h.d <= 3 ? 1 : 2) + (mix < 0.18 ? -1 : mix > 0.88 ? 1 : 0)));
      const variant = Math.floor(hash01(h.d, h.slot, 5) * 12);
      const art = h.kind === "frame" ? this.art.frame : this.art.house(tier, variant, h.kind === "home");
      s.texture = art.tex;
      s.anchor.set(art.ax, art.ay);
      s.position.set(p.x, p.y);
      s.zIndex = p.y;
      s.visible = true;
      s.alpha = 1;
      if (h.kind === "home" && (tier > 0 || variant % 2 === 0)) {
        const w = [22, 27, 34][tier]!, hh = [15, 19, 24][tier]!;
        this.chimneys.push({ x: p.x - w * 0.87 * 0.55 + 3, y: p.y - w * 0.5 * 0.55 - hh - hh * 0.9 * 0.55 - 2 });
      }
    });
    for (let i = houses.length; i < this.houseSprites.length; i++) this.houseSprites[i]!.visible = false;
    // tents for households without a home
    const tents = Math.min(40, homeless.size);
    while (this.tentSprites.length < tents) {
      const s = this.sprite(this.art.tent, 0, 0);
      this.objects.addChild(s);
      this.tentSprites.push(s);
    }
    this.tentSprites.forEach((s, i) => {
      s.visible = i < tents;
      const x = L.camp.x + (hash01(i, 1, 9) - 0.5) * 100, y = L.camp.y + (hash01(i, 2, 9) - 0.5) * 40;
      s.position.set(x, y);
      s.zIndex = y;
    });
  }

  updateLabels() {
    const L = this.layout!;
    const v = this.view!;
    for (const c of this.labels.removeChildren()) c.destroy({ children: true });
    const counts: Record<string, number> = {};
    for (const a of this.agents) counts[a.place] = (counts[a.place] ?? 0) + 1;
    const pupils = this.agents.filter((a) => a.role === "pupil").length;
    const homeless = new Set(v.household.filter((_, i) => !v.housed[i])).size;
    const frames = this.book.houses.filter((h) => h.kind === "frame").length;
    const [farm = 0, build = 0, teach = 0, heal = 0, trade = 0] = v.jobFilled;
    const s = L.sites;
    const label = (p: Pt, title: string, sub: string, dy = -70) => {
      const c = new Container();
      const t = new Text({ text: title, style: new TextStyle({ fontFamily: "Trebuchet MS, sans-serif", fontSize: 13, fontWeight: "700", fill: 0x3b2a1c }), resolution: 2 });
      const u = new Text({ text: sub, style: new TextStyle({ fontFamily: "Trebuchet MS, sans-serif", fontSize: 11, fill: 0x8a7660 }), resolution: 2 });
      const w = Math.max(t.width, u.width) + 18;
      const bg = new Graphics().roundRect(-w / 2, -2, w, sub ? 34 : 20, 8).fill({ color: 0xfbf3e2, alpha: 0.94 });
      t.anchor.set(0.5, 0);
      u.anchor.set(0.5, 0);
      u.y = 16;
      c.addChild(bg, t);
      if (sub) c.addChild(u);
      c.position.set(p.x, p.y + dy);
      this.labels.addChild(c);
    };
    label(s.school, "School", `${pupils} pupils · ${teach} teacher${teach === 1 ? "" : "s"}`, -95);
    label(s.healer, "Healer", heal ? `${heal} at work` : "no healer");
    label(L.square, "Market square", `${counts.market ?? 0} people here by day`, 44);
    label({ x: (s.fieldsA.x + s.fieldsB.x) / 2, y: (s.fieldsA.y + s.fieldsB.y) / 2 }, "Fields", `${farm} farmers`, 0);
    label(s.yard, "Builders' yard", frames ? `${build} builders · ${frames} homes going up` : `${build} builders`, -60);
    label(s.forest, "Woods", `${counts.forest ?? 0} labourers`, -40);
    label(s.quarry, "Quarry", `${counts.quarry ?? 0} labourers`, -40);
    label(s.dock, L.water.kind === "none" ? "Warehouse" : "Dock", `${Math.round(trade / 2)} traders`, -75);
    if (homeless) label(L.camp, "Camp", `${homeless} families without a home`, 30);
    this.rescaleLabels();
  }

  rescaleLabels() {
    const k = Math.min(2.2, Math.max(0.8, 1 / this.world.scale.x));
    for (const c of this.labels.children) c.scale.set(k);
    this.ring.scale.set(Math.max(1, 1 / this.world.scale.x));
  }

  colorFor(a: Agent): number {
    const v = this.view!;
    switch (this.props.lens) {
      case "literacy":
        return (v.education[a.index] ?? 0) > 0 ? 0x4f8fd0 : 0xb7ab98;
      case "mood": {
        const m = v.mood[a.index] ?? 0;
        return MOOD_COLORS[Math.max(0, Math.min(4, Math.floor((m + 1) * 2.5)))]!;
      }
      default:
        return ROLE_COLORS[a.role];
    }
  }

  frame(dt: number) {
    if (!this.layout || !this.view) return;
    if (!this.props.paused) this.time += dt;
    const t = this.time;
    const A = this.art;
    const sel = this.props.selectedId;
    let selState: AgentState | null = null;
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i]!;
      const s = this.states[i]!;
      const sp = this.walkerSprites[i]!;
      agentAt(a, t, s);
      if (a.id === sel) selState = s;
      sp.visible = s.visible;
      if (!s.visible) continue;
      const pose = s.anim === "bend" ? 2 : s.moving ? (Math.floor(t * 7 + a.id) & 1) : 3;
      const art = A.person(this.colorFor(a), s.carry, pose);
      if (sp.texture !== art.tex) {
        sp.texture = art.tex;
        sp.anchor.set(art.ax, art.ay);
      }
      sp.position.set(s.x, s.y);
      sp.scale.x = s.facing;
      sp.zIndex = s.y;
    }
    // selection ring follows the chosen citizen, or marks their house while they are indoors
    this.ring.visible = false;
    if (selState) {
      this.ring.visible = true;
      this.ring.position.set(selState.x, selState.y);
      this.ring.alpha = selState.visible ? 1 : 0.6;
      if (t - this.lastDoing > 0.3 || this.props.paused) {
        this.lastDoing = t;
        this.props.onSelectedDoing(selState.doing);
      }
    }
    if (this.vanes) this.vanes.rotation += dt * ((this.view.jobFilled[0] ?? 0) > 0 && !this.props.paused ? 0.8 : 0);
    // chimney smoke from lived-in homes
    const ch = this.chimneys;
    for (let k = 0; k < this.puffs.length; k++) {
      const p = this.puffs[k]!;
      if (!this.props.paused) p.life += dt / 3.2;
      if (p.life >= 1 || p.at.x === 0) {
        p.life %= 1;
        const c = ch.length ? ch[Math.floor(hash01(k, Math.floor(t / 3.2), 4) * ch.length)]! : null;
        p.s.visible = !!c;
        if (c) p.at = c;
      }
      if (!p.s.visible) continue;
      const l = p.life;
      p.s.position.set(p.at.x + l * 10 + Math.sin(l * 6 + k) * 2, p.at.y - l * 26);
      p.s.scale.set(0.5 + l * 1.1);
      p.s.alpha = 0.6 * (1 - l);
      p.s.zIndex = p.at.y + 200;
    }
  }

  /** Nearest visible walker, or a member of the clicked house. */
  pick(sx: number, sy: number): { id: number; agent: Agent | null } | null {
    const k = this.world.scale.x;
    const x = (sx - this.world.x) / k, y = (sy - this.world.y) / k;
    let best = -1, bd = (14 / Math.min(k, 1.4)) ** 2;
    for (let i = 0; i < this.agents.length; i++) {
      const s = this.states[i]!;
      if (!s.visible) continue;
      const d = (s.x - x) ** 2 + (s.y - 7 - y) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    if (best >= 0) return { id: this.agents[best]!.id, agent: this.agents[best]! };
    // a click on a house picks someone who lives there
    const L = this.layout!;
    let hh = -1, hd = 22 * 22;
    for (const h of this.book.houses) {
      if (h.kind !== "home") continue;
      const p = L.districts[h.d]!.plots[h.slot];
      if (!p) continue;
      const d = (p.x - x) ** 2 + (p.y - 12 - y) ** 2;
      if (d < hd) {
        hd = d;
        hh = h.household;
      }
    }
    if (hh < 0) return null;
    const v = this.view!;
    let pickI = -1;
    for (let i = 0; i < v.ids.length; i++) if (v.household[i] === hh && (pickI < 0 || v.age[i]! > v.age[pickI]!)) pickI = i;
    return pickI >= 0 ? { id: v.ids[pickI]!, agent: null } : null;
  }

  hoverText(sx: number, sy: number): string | null {
    const p = this.pick(sx, sy);
    if (!p) return null;
    const v = this.view!;
    if (!p.agent) return "A family home · click to meet them";
    const i = p.agent.index;
    const st = this.states[this.agents.indexOf(p.agent)]!;
    return `${ROLE_LABEL[p.agent.role]}, ${v.age[i]} · ${st.doing}`;
  }

  zoom(sx: number, sy: number, factor: number) {
    const k0 = this.world.scale.x;
    const k = Math.max(0.3, Math.min(3, k0 * factor));
    this.world.position.set(sx - ((sx - this.world.x) * k) / k0, sy - ((sy - this.world.y) * k) / k0);
    this.world.scale.set(k);
    this.rescaleLabels();
  }
}

/** The living town: a PixiJS scene where every walker is a real citizen. */
export function Town(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Scene | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    let disposed = false;
    const app = new Application();
    let scene: Scene | null = null;
    void app
      .init({ resizeTo: host.current!, background: GROUND[props.preset] ?? 0x7fae55, antialias: true, autoDensity: true, resolution: Math.min(2, window.devicePixelRatio || 1) })
      .then(() => {
        if (disposed) {
          app.destroy(true);
          return;
        }
        host.current!.appendChild(app.canvas);
        scene = new Scene(app, propsRef.current);
        sceneRef.current = scene;
        scene.update(propsRef.current.view, propsRef.current);
      });
    return () => {
      disposed = true;
      sceneRef.current = null;
      if (scene) app.destroy(true, { children: true, texture: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    sceneRef.current?.update(props.view, props);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.view, props.preset]);

  useEffect(() => {
    const s = sceneRef.current;
    if (!s) return;
    s.props = props;
    s.frame(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.lens, props.paused, props.selectedId]);

  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const local = (e: React.PointerEvent | React.WheelEvent) => {
    const b = host.current!.getBoundingClientRect();
    return [e.clientX - b.left, e.clientY - b.top] as const;
  };

  return (
    <div
      ref={host}
      className="town"
      onPointerDown={(e) => {
        drag.current = { x: e.clientX, y: e.clientY, moved: false };
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={(e) => {
        const s = sceneRef.current;
        if (!s) return;
        const d = drag.current;
        if (d) {
          const dx = e.clientX - d.x, dy = e.clientY - d.y;
          if (d.moved || Math.abs(dx) + Math.abs(dy) > 4) {
            d.moved = true;
            s.world.x += dx;
            s.world.y += dy;
            d.x = e.clientX;
            d.y = e.clientY;
            props.onHover(null);
          }
          return;
        }
        const [x, y] = local(e);
        const text = s.hoverText(x, y);
        props.onHover(text ? { x, y, text } : null);
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        if (d && !d.moved) {
          const [x, y] = local(e);
          const p = sceneRef.current?.pick(x, y);
          if (p) props.onPick(p.id);
        }
      }}
      onPointerLeave={() => props.onHover(null)}
      onWheel={(e) => {
        const [x, y] = local(e);
        sceneRef.current?.zoom(x, y, e.deltaY < 0 ? 1.12 : 1 / 1.12);
      }}
    />
  );
}
