import type { WhyView } from "../worker/protocol";
import { EVENT_ICONS, formatDate } from "./format";

/** Why did this happen? The causes recorded by the simulation, and the chain behind them. */
export function WhyPanel({ view, cityNames, onWhy, onPerson }: { view: WhyView; cityNames: string[]; onWhy: (id: number) => void; onPerson: (id: number) => void }) {
  const e = view.event;
  const total = e.causes.reduce((s, c) => s + (c.weight ?? 0), 0) || 1;
  return (
    <div className="why">
      <p className="muted small">
        {formatDate(e.tick)} · {e.cityId >= 0 ? cityNames[e.cityId] : "the world"}
      </p>
      <h2>
        <span className="icon">{EVENT_ICONS[e.kind] ?? "·"}</span> {e.summary}
      </h2>
      {view.people.length > 0 && (
        <p>
          {view.people.map((p) => (
            <button key={p.id} className="link chip" onClick={() => onPerson(p.id)}>
              {p.name} →
            </button>
          ))}
        </p>
      )}
      <h3>Why it happened</h3>
      <ul className="causes">
        {e.causes.map((c, i) => (
          <li key={i}>
            <div className="cause-bar">
              <i style={{ width: `${((c.weight ?? 0) / total) * 100}%` }} />
            </div>
            <span>{c.fact ?? ""}</span>
            {c.eventId !== undefined && (
              <button className="link small" onClick={() => onWhy(c.eventId!)}>
                follow this cause →
              </button>
            )}
          </li>
        ))}
      </ul>
      {view.chain.length > 0 && (
        <>
          <h3>The chain behind it</h3>
          <ol className="history">
            {view.chain.map((c) => (
              <li key={c.id}>
                <span className="date">{formatDate(c.tick)}</span>
                <span className="icon">{EVENT_ICONS[c.kind] ?? "·"}</span>
                <span>{c.summary}</span>
                <button className="link small" onClick={() => onWhy(c.id)}>
                  why?
                </button>
              </li>
            ))}
          </ol>
        </>
      )}
      <p className="muted small">Every cause shown here was recorded by the simulation when the event happened. Bars show how much each factor weighed.</p>
    </div>
  );
}
