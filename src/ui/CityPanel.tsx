import { useState } from "react";
import type { ModifierKind } from "../core/state";
import { PROVIDENCE_ACTS } from "../core/systems/providence";
import type { CityView, OverviewView, SearchView } from "../worker/protocol";
import { CityMap } from "./CityMap";
import { OCC_LABELS, pct } from "./format";
import { presetLabel } from "./Overview";
import { Sparkline } from "./Sparkline";

export function CityPanel(props: {
  overview: OverviewView;
  view: CityView | null;
  search: SearchView | null;
  query: string;
  onQuery: (q: string) => void;
  onBack: () => void;
  onPick: (id: number) => void;
  onAct: (kind: ModifierKind) => void;
}) {
  const { overview, view } = props;
  const cityId = view?.cityId ?? 0;
  const c = overview.cities[cityId];
  const [confirm, setConfirm] = useState<ModifierKind | null>(null);
  if (!view || !c) return <div className="panel">Loading city…</div>;
  const s = c.latest;
  return (
    <div className="city-panel">
      <div className="panel-head">
        <button className="link" onClick={props.onBack}>
          ← All cities
        </button>
        <h2>
          {c.name} <span className="muted">{presetLabel(c.preset)}</span>
        </h2>
        <span className="pop-big">{c.population.toLocaleString()} people</span>
      </div>
      <CityMap view={view} onPick={props.onPick} />
      <div className="city-grid">
        <section>
          <h3>Work</h3>
          <table className="jobs">
            <thead>
              <tr>
                <th>Occupation</th>
                <th>Workers</th>
                <th>Needed</th>
              </tr>
            </thead>
            <tbody>
              {OCC_LABELS.map((l, i) => (
                <tr key={l}>
                  <td>{l}</td>
                  <td>{view.jobFilled[i]}</td>
                  <td>{view.jobSlots[i]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section>
          <h3>Conditions</h3>
          <dl className="stats single">
            <div>
              <dt>Homes / households</dt>
              <dd>
                {view.housing} / {view.households}
              </dd>
            </div>
            <div>
              <dt>Food in store</dt>
              <dd>{view.foodStock.toLocaleString()} person-months</dd>
            </div>
            <div>
              <dt>City treasury</dt>
              <dd>{view.treasury.toLocaleString()} coins</dd>
            </div>
            {s && (
              <>
                <div>
                  <dt>Literacy</dt>
                  <dd>{pct(s.literacy)}</dd>
                </div>
                <div>
                  <dt>Wellbeing</dt>
                  <dd>{pct(s.wellbeing)}</dd>
                </div>
              </>
            )}
          </dl>
          <h4>Population over time</h4>
          <Sparkline values={c.history.map((h) => h.population)} width={280} height={44} />
          <h4>Literacy over time</h4>
          <Sparkline values={c.history.map((h) => h.literacy)} width={280} height={30} color="var(--teacher)" />
        </section>
        <section>
          <h3>Providence</h3>
          <p className="muted small">
            Change circumstances, never people. Influence: <strong>{overview.sandbox ? "unlimited" : Math.floor(overview.influence)}</strong>
          </p>
          <div className="acts">
            {(Object.keys(PROVIDENCE_ACTS) as ModifierKind[]).map((k) => {
              const a = PROVIDENCE_ACTS[k];
              const afford = overview.sandbox || overview.influence >= a.cost;
              return confirm === k ? (
                <div key={k} className="confirm">
                  <span>
                    {a.label} on {c.name}?
                  </span>
                  <button
                    className="danger"
                    onClick={() => {
                      props.onAct(k);
                      setConfirm(null);
                    }}
                  >
                    Yes
                  </button>
                  <button onClick={() => setConfirm(null)}>No</button>
                </div>
              ) : (
                <button key={k} disabled={!afford} onClick={() => setConfirm(k)} title={`${a.months} months`}>
                  {a.label} <span className="muted">· {a.cost}</span>
                </button>
              );
            })}
          </div>
          <h3>Notable people</h3>
          <ul className="people">
            {view.notable.map((n) => (
              <li key={n.note}>
                <button className="link" onClick={() => props.onPick(n.id)}>
                  {n.name}
                </button>{" "}
                <span className="muted">{n.note}</span>
              </li>
            ))}
          </ul>
          <h3>Find a citizen</h3>
          <input placeholder="Name…" value={props.query} onChange={(e) => props.onQuery(e.target.value)} />
          <ul className="people results">
            {props.search?.results.map((p) => (
              <li key={p.id}>
                <button className="link" onClick={() => props.onPick(p.id)}>
                  {p.name}
                </button>{" "}
                <span className="muted">
                  {p.age}
                  {p.alive ? "" : " · died"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
