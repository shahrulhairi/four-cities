import { useState } from "react";
import type { SimEvent } from "../core/events";
import { EVENT_ICONS, formatDate } from "./format";

export function EventFeed({ events, cityNames, followedId, onWhy }: { events: SimEvent[]; cityNames: string[]; followedId: number | null; onWhy: (id: number) => void }) {
  const [city, setCity] = useState(-1);
  const shown = events.filter((e) => city < 0 || e.cityId === city).slice(-120).reverse();
  return (
    <aside className="feed">
      <div className="feed-head">
        <h3>What is happening</h3>
        <select value={city} onChange={(e) => setCity(Number(e.target.value))}>
          <option value={-1}>All cities</option>
          {cityNames.map((n, i) => (
            <option key={n} value={i}>
              {n}
            </option>
          ))}
        </select>
      </div>
      {shown.length === 0 && <p className="muted small">Press play. Major events and the life you follow will appear here.</p>}
      <ol>
        {shown.map((e) => (
          <li key={e.id} className={`ev ${e.kind} ${followedId !== null && e.citizenIds.includes(followedId) ? "followed" : ""}`} onClick={() => onWhy(e.id)}>
            <span className="icon">{EVENT_ICONS[e.kind] ?? "·"}</span>
            <div>
              <div className="small muted">
                {formatDate(e.tick)}
                {e.cityId >= 0 ? ` · ${cityNames[e.cityId]}` : ""}
              </div>
              <div>{e.summary}</div>
            </div>
          </li>
        ))}
      </ol>
    </aside>
  );
}
