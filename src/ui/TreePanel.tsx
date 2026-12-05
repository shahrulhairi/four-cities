import type { TreeView } from "../worker/protocol";

const BOX_W = 132;
const BOX_H = 40;
const GAP_X = 14;
const ROW_H = 84;

/** Family tree over up to five generations around one person. */
export function TreePanel({ view, onPerson }: { view: TreeView; onPerson: (id: number) => void }) {
  const gens = [-2, -1, 0, 1, 2];
  const rows = gens.map((g) => view.nodes.filter((n) => n.gen === g).sort((a, b) => a.born - b.born || a.id - b.id));
  const width = Math.max(520, ...rows.map((r) => r.length * (BOX_W + GAP_X) + GAP_X));
  const pos = new Map<number, { x: number; y: number }>();
  rows.forEach((r, ri) => {
    const start = GAP_X;
    r.forEach((n, i) => pos.set(n.id, { x: start + i * (BOX_W + GAP_X), y: 16 + ri * ROW_H }));
  });
  const used = rows.map((r) => r.length > 0);
  const height = 16 + ROW_H * (used.lastIndexOf(true) + 1);
  return (
    <div className="tree">
      <h2>Family tree</h2>
      <p className="muted small">Click anyone to open their life. ✝ marks the dead.</p>
      <div className="tree-scroll">
        <svg width={width} height={height}>
          {view.nodes.flatMap((n) =>
            n.parents
              .filter((p) => pos.has(p))
              .map((p) => {
                const a = pos.get(p)!;
                const b = pos.get(n.id)!;
                const mid = (a.y + BOX_H + b.y) / 2;
                return (
                  <path
                    key={`${p}-${n.id}`}
                    d={`M${a.x + BOX_W / 2} ${a.y + BOX_H}V${mid}H${b.x + BOX_W / 2}V${b.y}`}
                    fill="none"
                    stroke="var(--line)"
                  />
                );
              }),
          )}
          {view.nodes.map((n) => {
            const p = pos.get(n.id)!;
            return (
              <g key={n.id} className={`node ${n.id === view.rootId ? "root" : ""} ${n.alive ? "" : "dead"}`} onClick={() => onPerson(n.id)}>
                <rect x={p.x} y={p.y} width={BOX_W} height={BOX_H} rx={6} />
                <text x={p.x + 8} y={p.y + 16}>
                  {n.name.length > 18 ? `${n.name.slice(0, 17)}…` : n.name}
                </text>
                <text x={p.x + 8} y={p.y + 32} className="sub">
                  {n.born}–{n.died ?? ""} {n.alive ? "" : "✝"}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
