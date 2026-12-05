import { useState } from "react";
import type { ModifierKind } from "../core/state";
import { PROVIDENCE_ACTS } from "../core/systems/providence";
import type { CitizenView, CityView, OverviewView, SearchView } from "../worker/protocol";
import { cssColor, OCC_LABELS, pct } from "./format";
import { presetLabel } from "./Overview";
import { Sparkline } from "./Sparkline";
import { type Hover, type Lens, ROLE_COLORS, Town } from "./town/Town";

const LENSES: { lens: Lens; icon: string; title: string }[] = [
  { lens: "village", icon: "🏡", title: "Village: colour by work" },
  { lens: "literacy", icon: "✎", title: "Who can read" },
  { lens: "mood", icon: "♥", title: "How happy people are" },
];

const LEGENDS: Record<Lens, { color: number; label: string }[]> = {
  village: [
    { color: ROLE_COLORS.farmer, label: "Farmer" },
    { color: ROLE_COLORS.builder, label: "Builder" },
    { color: ROLE_COLORS.teacher, label: "Teacher" },
    { color: ROLE_COLORS.healer, label: "Healer" },
    { color: ROLE_COLORS.trader, label: "Trader" },
    { color: ROLE_COLORS.labourer, label: "Labourer" },
    { color: ROLE_COLORS.pupil, label: "Child" },
    { color: ROLE_COLORS.retired, label: "Retired" },
    { color: ROLE_COLORS.idle, label: "No work" },
  ],
  literacy: [
    { color: 0x4f8fd0, label: "Can read" },
    { color: 0xb7ab98, label: "Cannot read" },
  ],
  mood: [
    { color: 0x5fa85a, label: "Happy" },
    { color: 0xe9c25a, label: "Getting by" },
    { color: 0xc9584a, label: "Unhappy" },
  ],
};

export function CityPanel(props: {
  overview: OverviewView;
  cityId: number;
  view: CityView | null;
  search: SearchView | null;
  selected: CitizenView | null;
  selectedId: number | null;
  query: string;
  onQuery: (q: string) => void;
  onCity: (id: number | null) => void;
  onSelect: (id: number | null) => void;
  onOpen: (id: number) => void;
  onTree: (id: number) => void;
  onFollow: (id: number | null) => void;
  onAct: (kind: ModifierKind) => void;
}) {
  const { overview, view } = props;
  const c = overview.cities[props.cityId];
  const [lens, setLens] = useState<Lens>("village");
  const [hover, setHover] = useState<Hover | null>(null);
  const [doing, setDoing] = useState("");
  const [ledger, setLedger] = useState(false);
  if (!c) return null;
  const s = c.latest;
  const food = view && c.population > 0 ? view.foodStock / c.population : 0;

  return (
    <div className="city-view">
      {view ? (
        <Town
          view={view}
          preset={c.preset}
          lens={lens}
          paused={overview.speed === "paused"}
          selectedId={props.selectedId}
          onPick={(id) => props.onSelect(id)}
          onHover={setHover}
          onSelectedDoing={setDoing}
        />
      ) : (
        <div className="town loading">Walking into {c.name}…</div>
      )}

      <div className="hud-card city-card-hud">
        <b>{c.name}</b>
        <span>
          {presetLabel(c.preset)} · {c.population.toLocaleString()} people
        </span>
        <div className="tabs">
          <u onClick={() => props.onCity(null)}>All</u>
          {overview.cities.map((x, i) => (
            <u key={x.name} className={i === props.cityId ? "on" : ""} onClick={() => props.onCity(i)}>
              {x.name}
            </u>
          ))}
        </div>
      </div>

      <div className="pills">
        <span className="pill" title="Food in store, in months for everyone">
          <i style={{ background: "#f3d27a" }}>🍞</i>
          {food.toFixed(1)} mo<small>food</small>
        </span>
        <span className="pill" title="City treasury">
          <i style={{ background: "#f0d99a" }}>●</i>
          {view ? view.treasury.toLocaleString() : "…"}
          <small>coins</small>
        </span>
        <span className="pill" title="Homes / households">
          <i style={{ background: "#e9c08a" }}>⌂</i>
          {view ? `${view.housing}/${view.households}` : "…"}
          <small>homes</small>
        </span>
        {s && (
          <>
            <span className="pill" title="Adults who can read">
              <i style={{ background: "#bcd9ef" }}>✎</i>
              {pct(s.literacy)}
              <small>read</small>
            </span>
            <span className="pill" title="Wellbeing">
              <i style={{ background: "#f4b8a8" }}>♥</i>
              {pct(s.wellbeing)}
              <small>happy</small>
            </span>
          </>
        )}
      </div>

      <div className="lens">
        {LENSES.map((l) => (
          <b key={l.lens} title={l.title} className={lens === l.lens ? "on" : ""} onClick={() => setLens(l.lens)}>
            {l.icon}
          </b>
        ))}
        <b title="City ledger: work, providence, people" className={ledger ? "on" : ""} onClick={() => setLedger(!ledger)}>
          ☰
        </b>
      </div>

      <div className="legend-hud">
        {LEGENDS[lens].map((l) => (
          <span key={l.label}>
            <i style={{ background: cssColor(l.color) }} />
            {l.label}
          </span>
        ))}
      </div>

      {hover && (
        <div className="tooltip" style={{ left: hover.x + 14, top: hover.y + 10 }}>
          {hover.text}
        </div>
      )}

      {props.selectedId !== null && (
        <CitizenCard
          v={props.selected && props.selected.id === props.selectedId ? props.selected : null}
          doing={doing}
          onClose={() => props.onSelect(null)}
          onOpen={props.onOpen}
          onTree={props.onTree}
          onFollow={props.onFollow}
        />
      )}

      {ledger && view && (
        <div className="ledger">
          <div className="ledger-head">
            <h2>{c.name} ledger</h2>
            <button className="link" onClick={() => setLedger(false)}>
              Close ✕
            </button>
          </div>
          <Ledger {...props} view={view} />
        </div>
      )}
    </div>
  );
}

const CARD_NEEDS: [string, string][] = [
  ["food", "food"],
  ["shelter", "home"],
  ["financial", "money"],
  ["social", "friends"],
  ["intimacy", "love"],
];

function CitizenCard(props: {
  v: CitizenView | null;
  doing: string;
  onClose: () => void;
  onOpen: (id: number) => void;
  onTree: (id: number) => void;
  onFollow: (id: number | null) => void;
}) {
  const v = props.v;
  if (!v) return <div className="hud-card citizen-card">Finding them…</div>;
  return (
    <div className="hud-card citizen-card">
      <header>
        <div className="face" />
        <div>
          <h3>{v.name}</h3>
          <span>
            {v.age} · {v.occupation.toLowerCase()} · {v.education === "no schooling" ? "never schooled" : `${v.education} school`}
          </span>
        </div>
        <button className="link close" onClick={props.onClose} title="Close">
          ✕
        </button>
      </header>
      <div className="doing">{v.alive ? props.doing || "…" : `Died aged ${v.age}`}</div>
      <div className="needs">
        {CARD_NEEDS.map(([key, label]) => {
          const n = v.needs.find((x) => x.name === key)?.value ?? 0;
          return (
            <div key={key}>
              {label}
              <i style={{ ["--v" as string]: `${Math.round(n * 100)}%`, ["--c" as string]: n < 0.35 ? "#d8665a" : n < 0.6 ? "#e9a04a" : "#7fb069" }} />
            </div>
          );
        })}
      </div>
      <footer>
        {v.alive && (
          <button className={`btn ${v.followed ? "" : "alt"}`} onClick={() => props.onFollow(v.followed ? null : v.id)}>
            {v.followed ? "Following" : "Follow"}
          </button>
        )}
        <button className="btn alt" onClick={() => props.onTree(v.id)}>
          Family
        </button>
        <button className="btn" onClick={() => props.onOpen(v.id)}>
          Life story
        </button>
      </footer>
    </div>
  );
}

function Ledger(props: {
  overview: OverviewView;
  cityId: number;
  view: CityView;
  search: SearchView | null;
  query: string;
  onQuery: (q: string) => void;
  onSelect: (id: number | null) => void;
  onAct: (kind: ModifierKind) => void;
}) {
  const { overview, view } = props;
  const c = overview.cities[props.cityId]!;
  const [confirm, setConfirm] = useState<ModifierKind | null>(null);
  return (
    <div className="ledger-body">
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
      <h4>Population over time</h4>
      <Sparkline values={c.history.map((h) => h.population)} width={300} height={44} />
      <h4>Literacy over time</h4>
      <Sparkline values={c.history.map((h) => h.literacy)} width={300} height={30} color="var(--teacher)" />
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
            <button className="link" onClick={() => props.onSelect(n.id)}>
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
            <button className="link" onClick={() => props.onSelect(p.id)}>
              {p.name}
            </button>{" "}
            <span className="muted">
              {p.age}
              {p.alive ? "" : " · died"}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
