import type { OverviewView } from "../worker/protocol";
import { CONDITION_LABELS, pct } from "./format";
import { Sparkline } from "./Sparkline";

export function Overview({ view, onOpenCity }: { view: OverviewView; onOpenCity: (id: number) => void }) {
  return (
    <div className="overview">
      {view.cities.map((c, i) => {
        const s = c.latest;
        const prev = c.history.at(-2);
        const growth = s && prev && prev.population > 0 ? (s.population - prev.population) / prev.population : 0;
        return (
          <button key={c.name} className="city-card" onClick={() => onOpenCity(i)}>
            <div className="card-head">
              <div>
                <h2>{c.name}</h2>
                <span className="muted">{presetLabel(c.preset)}</span>
              </div>
              <div className="pop">
                <strong>{c.population.toLocaleString()}</strong>
                <span className={growth >= 0 ? "up" : "down"}>
                  {growth >= 0 ? "▲" : "▼"} {Math.abs(growth * 100).toFixed(1)}%/yr
                </span>
              </div>
            </div>
            <Sparkline values={c.history.map((h) => h.population)} width={300} />
            {s ? (
              <dl className="stats">
                <Stat label="Average age" value={s.averageAge.toFixed(1)} />
                <Stat label="Employment" value={pct(s.employment)} />
                <Stat label="Literacy" value={pct(s.literacy)} />
                <Stat label="Avg wealth" value={`${s.averageWealth.toFixed(0)} coins`} />
                <Stat label="Food security" value={pct(s.foodSecurity)} />
                <Stat label="Wellbeing" value={pct(s.wellbeing)} />
                <Stat label="Births / deaths" value={`${s.births} / ${s.deaths}`} />
                <Stat label="Food price" value={`${(c.foodPrice / 100).toFixed(2)}`} />
              </dl>
            ) : (
              <p className="muted">First census at the end of year 0.</p>
            )}
            <div className="badges">
              {c.conditions.map((m) => (
                <span key={m.kind} className={`badge ${m.kind}`}>
                  {CONDITION_LABELS[m.kind]} · {m.monthsLeft} mo
                </span>
              ))}
              {c.weather < 0.75 && <span className="badge drought">Poor rains this year</span>}
              {c.weather > 1.2 && <span className="badge harvest">Bountiful year</span>}
            </div>
          </button>
        );
      })}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

export function presetLabel(p: string): string {
  return { river: "River valley", coast: "Harbour coast", highland: "Highlands", plains: "Dry plains" }[p] ?? p;
}
