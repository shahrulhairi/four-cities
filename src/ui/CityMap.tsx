import { Application, Graphics, Text, TextStyle } from "pixi.js";
import { useEffect, useRef, useState } from "react";
import type { CityView } from "../worker/protocol";
import { OCC_COLORS, OCC_LABELS } from "./format";

const W = 760;
const H = 420;
const COLS = 3;
const ROWS = 2;
const DISTRICT_NAMES = ["Poorest quarter", "Lower town", "Middle town", "Market streets", "Upper town", "Wealthiest quarter"];

/** Deterministic pseudo-random in [0,1) from an integer, for stable layout. */
function hash01(n: number): number {
  let x = (n + 0x9e3779b9) | 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

interface Dot {
  x: number;
  y: number;
  i: number;
}

/** District map: every dot is a living citizen, placed by household, coloured by work. */
export function CityMap({ view, onPick }: { view: CityView; onPick: (id: number) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const appRef = useRef<Application | null>(null);
  const gRef = useRef<Graphics | null>(null);
  const dotsRef = useRef<Dot[]>([]);
  const [hover, setHover] = useState<{ x: number; y: number; text: string } | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;

  useEffect(() => {
    let disposed = false;
    const app = new Application();
    void app.init({ width: W, height: H, background: 0x151a21, antialias: true }).then(() => {
      if (disposed) {
        app.destroy(true);
        return;
      }
      host.current?.appendChild(app.canvas);
      app.canvas.style.width = "100%";
      app.canvas.style.height = "auto";
      const style = new TextStyle({ fill: 0x8b97a6, fontSize: 11, fontFamily: "system-ui" });
      for (let d = 0; d < 6; d++) {
        const r = rect(d);
        const frame = new Graphics().roundRect(r.x, r.y, r.w, r.h, 8).stroke({ color: 0x2a3340, width: 1 });
        app.stage.addChild(frame);
        const t = new Text({ text: DISTRICT_NAMES[d] ?? "", style });
        t.x = r.x + 8;
        t.y = r.y + 6;
        app.stage.addChild(t);
      }
      const g = new Graphics();
      app.stage.addChild(g);
      appRef.current = app;
      gRef.current = g;
      draw();
    });
    return () => {
      disposed = true;
      if (appRef.current) appRef.current.destroy(true);
      appRef.current = null;
      gRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => draw(), [view]);

  function rect(d: number) {
    const cw = (W - 24) / COLS;
    const ch = (H - 24) / ROWS;
    const col = d % COLS;
    const row = ROWS - 1 - Math.floor(d / COLS);
    return { x: 8 + col * (cw + 4), y: 8 + row * (ch + 4), w: cw, h: ch };
  }

  function draw() {
    const g = gRef.current;
    if (!g) return;
    const v = viewRef.current;
    g.clear();
    const dots: Dot[] = [];
    const memberIndex = new Map<number, number>();
    for (let i = 0; i < v.ids.length; i++) {
      const hh = v.household[i] as number;
      const k = memberIndex.get(hh) ?? 0;
      memberIndex.set(hh, k + 1);
      const r = rect(v.district[i] as number);
      const hx = r.x + 14 + hash01(hh * 2) * (r.w - 28);
      const hy = r.y + 26 + hash01(hh * 2 + 1) * (r.h - 38);
      const angle = k * 2.399;
      const rad = k === 0 ? 0 : 3 + 1.6 * Math.sqrt(k);
      const x = hx + Math.cos(angle) * rad;
      const y = hy + Math.sin(angle) * rad;
      const occ = v.occupation[i] as number;
      const a = v.age[i] as number;
      const color = occ >= 0 ? (OCC_COLORS[occ] as number) : occ === -2 ? 0xc9c3b8 : a < 14 ? 0x5d6878 : 0xd85c5c;
      g.circle(x, y, a < 14 ? 1.6 : 2.4).fill(color);
      dots.push({ x, y, i });
    }
    dotsRef.current = dots;
  }

  function nearest(e: React.MouseEvent): Dot | null {
    const canvas = host.current?.querySelector("canvas");
    if (!canvas) return null;
    const b = canvas.getBoundingClientRect();
    const x = ((e.clientX - b.left) / b.width) * W;
    const y = ((e.clientY - b.top) / b.height) * H;
    let best: Dot | null = null;
    let bd = 36;
    for (const d of dotsRef.current) {
      const dd = (d.x - x) ** 2 + (d.y - y) ** 2;
      if (dd < bd) {
        bd = dd;
        best = d;
      }
    }
    return best;
  }

  return (
    <div className="map-wrap">
      <div
        ref={host}
        className="map"
        onMouseMove={(e) => {
          const d = nearest(e);
          if (!d) return setHover(null);
          const v = viewRef.current;
          const occ = v.occupation[d.i] as number;
          const what = occ >= 0 ? OCC_LABELS[occ] : occ === -2 ? "Retired" : (v.age[d.i] as number) < 14 ? "Child" : "Unemployed";
          setHover({ x: e.nativeEvent.offsetX, y: e.nativeEvent.offsetY, text: `${what}, ${v.age[d.i]}` });
        }}
        onMouseLeave={() => setHover(null)}
        onClick={(e) => {
          const d = nearest(e);
          if (d) onPick(viewRef.current.ids[d.i] as number);
        }}
      />
      {hover && (
        <div className="tooltip" style={{ left: hover.x + 12, top: hover.y + 12 }}>
          {hover.text} · click to open
        </div>
      )}
      <div className="legend">
        {OCC_LABELS.map((l, i) => (
          <span key={l}>
            <i style={{ background: `#${(OCC_COLORS[i] as number).toString(16)}` }} />
            {l}
          </span>
        ))}
        <span>
          <i style={{ background: "#d85c5c" }} />
          Unemployed
        </span>
        <span>
          <i style={{ background: "#c9c3b8" }} />
          Retired
        </span>
        <span>
          <i style={{ background: "#5d6878" }} />
          Child
        </span>
      </div>
    </div>
  );
}
